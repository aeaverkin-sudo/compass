"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { useRouter } from "next/navigation";
import { useAccountStatus } from "@/shared/hooks/use-account-status";
import {
  beginContactPull,
  contactPullFires,
  continueContactPull,
  resetContactPull,
} from "@/shared/lib/new-contact-pull";
import { COMPACT_DECK, useAppStore } from "@/shared/store/app-store";
import { uploadAttachment } from "@/shared/services/attachment-upload";
import { warmImage } from "@/shared/services/card-photo";
import type { Card, ContactItem } from "@/shared/types";
import { cn } from "@/lib/utils";
import {
  CARD_CAROUSEL_GAP_PX,
  carouselSlideWidthPx,
  type MainScreenMode,
} from "../layout";
import { AddPortfolioSlide } from "./add-portfolio-slide";
import { BusinessCard, FOLD_DROP_PX } from "./business-card";

const ADD_SLIDE_ID = "__add__";

/** Off: the pull listeners are not attached, and the deck is unchanged. */
const NEW_CONTACT_PULL = true;
const NEW_CONTACT_HOLD_MS = 1000;
const NEW_CONTACT_PULL_PX = 24;

type CardCarouselProps = {
  cards: Card[];
  activeIndex: number;
  contactItems: ContactItem[];
  mode: MainScreenMode;
  canAddCard: boolean;
  libraryCardHeightPx?: number;
  onActiveIndexChange: (index: number) => void;
  onUpdateCard: (id: string, data: Partial<Card>) => void;
  /** Real cards are lowered by this while the column is raised for the add slide. */
  cardLiftPx?: number;
  /** Top of the add column inside the white area above the sky bar. */
  addFrameTopPx?: number;
  /** The offset stays mounted through Edit so its top can move with the column. */
  holdCardLift?: boolean;
  onEmptyAreaTap: () => void;
  editing?: boolean;
  fillHint?: boolean;
  onFill?: (cardId: string, zoneId?: string, itemId?: string) => void;
  /** Opens the editor for the card under the tap. */
  onEdit?: (cardId: string) => void;
  /** Guest event pass: the card's empty next section opens the add line. Absent for other cards. */
  addNextFor?: (card: Card) => (() => void) | undefined;
  composeOnMount?: boolean;
  openZone?: string | null;
  /** The row a double tap asked to put the cursor in. */
  openItemId?: string | null;
  /** Bumped only by Edit info. Other edit entries leave the scroll where it is. */
  editFromTop?: number;
  /** The visible card's add line. The plate's + calls it inside the tap. */
  openAddRef?: RefObject<(() => void) | null>;
  onComposingChange?: (open: boolean) => void;
  /** Trial: the add slide looks empty but taps ask the person to register. */
  /** Line under the portfolio name and share control. A function picks it per card. */
  shareFootnote?: ReactNode | ((card: Card) => ReactNode);
  /** Card id → pass line under the QR, for a guest's event cards. */
  passMarks?: Record<string, string>;
  /** Card view in Account. The deck folds owner cards when this is on. */
  compactOn?: boolean;
  /** Temporary fold for the visible card. Null follows the setting. */
  foldOverride?: boolean | null;
  onFoldToggle?: () => void;
  /** How far the add slide has come in, 0…1. 0 when there is no add slide or the deck is gone. */
  onAddProgress?: (progress: number) => void;
};

export const CardCarousel = memo(function CardCarousel({
  cards,
  activeIndex,
  contactItems,
  mode,
  canAddCard,
  libraryCardHeightPx,
  onActiveIndexChange,
  onUpdateCard,
  cardLiftPx = 0,
  addFrameTopPx = 0,
  holdCardLift = false,
  onEmptyAreaTap,
  editing = false,
  fillHint = false,
  onFill,
  onEdit,
  addNextFor,
  composeOnMount = false,
  openZone = null,
  openItemId = null,
  editFromTop = 0,
  openAddRef,
  onComposingChange,
  shareFootnote,
  passMarks,
  compactOn = false,
  foldOverride = null,
  onFoldToggle,
  onAddProgress,
}: CardCarouselProps) {
  const footnoteFor = (card: Card) => (typeof shareFootnote === "function" ? shareFootnote(card) : shareFootnote);
  const scrollRef = useRef<HTMLDivElement>(null);
  const syncingScroll = useRef(false);
  const scrolledRecently = useRef(false);
  const scrollResetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeRef = useRef(activeIndex);
  const pullIndexRef = useRef(activeIndex);
  pullIndexRef.current = activeIndex;
  const pullCardsRef = useRef(cards.length);
  pullCardsRef.current = cards.length;
  const [pullLabel, setPullLabel] = useState(false);
  const pullLabelRef = useRef<HTMLParagraphElement>(null);
  const router = useRouter();
  const [containerWidth, setContainerWidth] = useState(0);

  const isBrowse = mode === "browse";
  const portfolioLimit = useAccountStatus()?.portfolioLimit ?? null;
  const foldFor = (index: number) => {
    if (!COMPACT_DECK || !isBrowse) return false;
    if (index === activeIndex && foldOverride != null) return foldOverride;
    return compactOn;
  };
  const multiSlide = cards.length > 1 || canAddCard;
  const activeCard = cards[activeIndex] ?? cards[0];

  const slideIds = useMemo(() => {
    const ids = cards.map((card) => card.id);
    if (canAddCard) ids.push(ADD_SLIDE_ID);
    return ids;
  }, [cards, canAddCard]);

  const slideGapPx = CARD_CAROUSEL_GAP_PX;
  const awaitingWidth = containerWidth === 0;
  const slideWidthPx = useMemo(() => {
    if (!multiSlide || containerWidth === 0) return 0;
    return carouselSlideWidthPx(containerWidth, true);
  }, [containerWidth, multiSlide]);

  useLayoutEffect(() => {
    if (!multiSlide) return;

    const sync = () => {
      const node = scrollRef.current;
      if (!node) return;
      const width = isBrowse ? node.clientWidth : document.documentElement.clientWidth;
      if (width <= 0) return;
      setContainerWidth((prev) => (prev === width ? prev : width));
    };
    sync();

    const node = scrollRef.current;
    if (!node) return;
    const observer = new ResizeObserver(sync);
    observer.observe(node);
    window.addEventListener("resize", sync);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", sync);
    };
    // Re-bind when the empty measurer is replaced by the live carousel. The first node is gone after that.
  }, [multiSlide, isBrowse, awaitingWidth]);

  const scrollLeftForIndex = useCallback(
    (index: number) => {
      const node = scrollRef.current;
      if (!node || slideWidthPx === 0) return 0;
      return index * (slideWidthPx + slideGapPx);
    },
    [slideGapPx, slideWidthPx],
  );

  const addProgressRef = useRef(onAddProgress);
  addProgressRef.current = onAddProgress;
  const reportAddProgress = useCallback(() => {
    const report = addProgressRef.current;
    if (!report) return;
    const addIndex = slideIds.indexOf(ADD_SLIDE_ID);
    const node = scrollRef.current;
    if (addIndex < 0 || !node || slideWidthPx === 0) {
      report(0);
      return;
    }
    const step = slideWidthPx + slideGapPx;
    report(Math.min(1, Math.max(0, (node.scrollLeft - (addIndex - 1) * step) / step)));
  }, [slideGapPx, slideIds, slideWidthPx]);

  useEffect(() => () => addProgressRef.current?.(0), []);

  const sheetTotalCount =
    portfolioLimit !== null && portfolioLimit >= cards.length ? portfolioLimit : cards.length;

  const savePickedPhoto = useCallback(
    (cardId: string, photo: string | null, file?: File) => {
      if (!photo || !file) {
        onUpdateCard(cardId, { photo: undefined, photoAttachmentId: undefined });
        return;
      }
      onUpdateCard(cardId, { photo });
      void uploadAttachment({ file, kind: "card-photo", cardId })
        .then(async (ready) => {
          const current = useAppStore.getState().cards.find((card) => card.id === cardId);
          if (current?.photo !== photo) return;
          onUpdateCard(cardId, { photoAttachmentId: ready.attachmentId });
          await warmImage(`/f/${ready.attachmentId}`);
          const latest = useAppStore.getState().cards.find((card) => card.id === cardId);
          if (latest?.photo !== photo || latest.photoAttachmentId !== ready.attachmentId) return;
          onUpdateCard(cardId, { photo: undefined });
        })
        .catch((error: unknown) => {
          console.error("[card-photo]", error);
        });
    },
    [onUpdateCard],
  );

  /** Once the swipe settles, every card out of frame goes back to its top. The one in frame is left alone. */
  const topLeftCards = useCallback(() => {
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => {
      settleTimer.current = null;
      const slides = scrollRef.current?.querySelectorAll<HTMLElement>(".compass-carousel-slide");
      slides?.forEach((slide, index) => {
        if (index === activeRef.current) return;
        slide.querySelectorAll<HTMLElement>(".compass-card-scroll").forEach((scroller) => {
          if (scroller.scrollTop !== 0) scroller.scrollTo({ top: 0, behavior: "auto" });
        });
      });
    }, 180);
  }, []);

  useEffect(() => () => {
    if (settleTimer.current) clearTimeout(settleTimer.current);
  }, []);

  useEffect(() => {
    activeRef.current = activeIndex;
    if (!editing) topLeftCards();
  }, [activeIndex, editing, topLeftCards]);

  useLayoutEffect(() => {
    if (!multiSlide || slideWidthPx === 0) return;
    const node = scrollRef.current;
    if (!node) return;
    const left = scrollLeftForIndex(activeIndex);
    if (Math.abs(node.scrollLeft - left) < 1) return;
    syncingScroll.current = true;
    node.scrollLeft = left;
    reportAddProgress();
    requestAnimationFrame(() => {
      syncingScroll.current = false;
    });
  }, [activeIndex, multiSlide, reportAddProgress, scrollLeftForIndex, slideWidthPx]);

  useLayoutEffect(() => {
    reportAddProgress();
  }, [reportAddProgress]);

  const lockedScroll = useRef<number | null>(null);

  useEffect(() => {
    const node = scrollRef.current;
    if (!editing) {
      lockedScroll.current = null;
      return;
    }
    if (!node) return;
    lockedScroll.current = node.scrollLeft;
  }, [editing]);

  useEffect(() => {
    const node = scrollRef.current;
    if (!node || !editing) return;
    let startX = 0;
    let startY = 0;
    const onStart = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!touch) return;
      startX = touch.clientX;
      startY = touch.clientY;
    };
    const onMove = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!touch) return;
      const dx = Math.abs(touch.clientX - startX);
      const dy = Math.abs(touch.clientY - startY);
      if (dx > dy) event.preventDefault();
    };
    node.addEventListener("touchstart", onStart, { passive: true });
    node.addEventListener("touchmove", onMove, { passive: false });
    return () => {
      node.removeEventListener("touchstart", onStart);
      node.removeEventListener("touchmove", onMove);
    };
  }, [editing, slideWidthPx]);

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    const block = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Element) || !target.closest("[data-reordering]")) return;
      event.stopPropagation();
      if (event.cancelable) event.preventDefault();
    };
    node.addEventListener("touchmove", block, { passive: false });
    node.addEventListener("pointermove", block);
    return () => {
      node.removeEventListener("touchmove", block);
      node.removeEventListener("pointermove", block);
    };
  }, [slideWidthPx]);

  useEffect(() => {
    if (!NEW_CONTACT_PULL || slideWidthPx === 0) return;
    const node = scrollRef.current;
    if (!node) return;

    let alive = true;
    let opened = false;
    let pull = resetContactPull();
    let startX = 0;
    let startY = 0;
    let heldAt = 0;
    let timer = 0;
    let lastDx = 0;
    let lastDy = 0;

    const clearTimer = () => {
      if (timer) window.clearTimeout(timer);
      timer = 0;
    };
    const showLabel = (on: boolean) => {
      if (!alive) return;
      setPullLabel((current) => (current === on ? current : on));
    };
    const fieldFocused = () => {
      const el = document.activeElement;
      return el instanceof HTMLElement && (el.isContentEditable || el.matches("input, textarea, select"));
    };
    const scene = () => ({
      index: pullIndexRef.current,
      editing,
      arranging: Boolean(node.querySelector("[data-reordering]")),
      focused: fieldFocused(),
    });
    const watch = (dx: number, dy: number, heldMs: number) => {
      if (!alive || opened) return;
      lastDx = dx;
      lastDy = dy;
      const next = continueContactPull(
        pull,
        { dx, dy, heldMs, ...scene() },
        NEW_CONTACT_PULL_PX,
        NEW_CONTACT_HOLD_MS,
      );
      if (contactPullFires(next)) {
        opened = true;
        clearTimer();
        pull = resetContactPull();
        showLabel(false);
        router.push("/network/new");
        return;
      }
      if (!next.holding) {
        clearTimer();
        heldAt = 0;
      } else if (!heldAt) {
        heldAt = Date.now();
        timer = window.setTimeout(() => {
          timer = 0;
          watch(lastDx, lastDy, NEW_CONTACT_HOLD_MS);
        }, NEW_CONTACT_HOLD_MS);
      }
      pull = next;
      showLabel(next.holding);
    };
    const drop = () => {
      clearTimer();
      heldAt = 0;
      pull = resetContactPull();
      showLabel(false);
    };
    const onStart = (event: TouchEvent) => {
      if (opened) return;
      drop();
      if (event.touches.length !== 1) return;
      const touch = event.touches[0];
      if (!touch) return;
      const raw = event.target;
      const element = raw instanceof Element ? raw : raw instanceof Node ? raw.parentElement : null;
      const onControl = Boolean(
        element?.closest("[data-no-swipe], button, input, textarea, select, [contenteditable]"),
      );
      startX = touch.clientX;
      startY = touch.clientY;
      lastDx = 0;
      lastDy = 0;
      const here = scene();
      pull = beginContactPull(
        {
          ...here,
          // A guest card is a different screen. This deck is never that screen.
          guest: false,
          addSlide: here.index >= pullCardsRef.current || pullCardsRef.current === 0,
          browsing: isBrowse,
          edgeX: touch.clientX,
          onControl,
        },
        NEW_CONTACT_PULL_PX,
      );
    };
    const onMove = (event: TouchEvent) => {
      if (!pull.armed || opened) return;
      if (event.touches.length !== 1) {
        drop();
        return;
      }
      const touch = event.touches[0];
      if (!touch) return;
      watch(touch.clientX - startX, touch.clientY - startY, heldAt ? Date.now() - heldAt : 0);
    };
    const onEnd = () => {
      if (opened) return;
      drop();
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") onEnd();
    };

    node.addEventListener("touchstart", onStart, { passive: true });
    node.addEventListener("touchmove", onMove, { passive: true });
    node.addEventListener("touchend", onEnd, { passive: true });
    node.addEventListener("touchcancel", onEnd, { passive: true });
    document.addEventListener("visibilitychange", onHide);
    return () => {
      alive = false;
      clearTimer();
      setPullLabel((current) => (current ? false : current));
      node.removeEventListener("touchstart", onStart);
      node.removeEventListener("touchmove", onMove);
      node.removeEventListener("touchend", onEnd);
      node.removeEventListener("touchcancel", onEnd);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [editing, isBrowse, router, slideWidthPx, activeIndex]);

  /** The label's middle sits on the middle of the folded first card, folded or not. */
  useLayoutEffect(() => {
    const label = pullLabelRef.current;
    const box = label?.parentElement;
    const anchor = scrollRef.current?.querySelector<HTMLElement>(".compass-carousel-slide [data-fold-anchor]");
    if (!label || !box || !anchor) return;
    const plate = anchor.getBoundingClientRect();
    label.style.top = `${plate.top + plate.height / 2 + FOLD_DROP_PX - box.getBoundingClientRect().top}px`;
  }, [pullLabel]);

  const markScrolled = () => {
    scrolledRecently.current = true;
    if (scrollResetTimer.current) clearTimeout(scrollResetTimer.current);
    scrollResetTimer.current = setTimeout(() => {
      scrolledRecently.current = false;
    }, 280);
  };

  const handleScroll = () => {
    reportAddProgress();
    const node = scrollRef.current;
    if (!node || syncingScroll.current || !multiSlide || slideWidthPx === 0) return;
    if (!editing) topLeftCards();
    if (editing) {
      const locked = lockedScroll.current;
      if (locked != null && Math.abs(node.scrollLeft - locked) > 1) {
        syncingScroll.current = true;
        node.scrollLeft = locked;
        requestAnimationFrame(() => {
          syncingScroll.current = false;
        });
      }
      return;
    }
    if (node.querySelector("textarea:focus, input:focus, [contenteditable]:focus")) return;
    const step = slideWidthPx + slideGapPx;
    const viewportCenter = node.scrollLeft + node.clientWidth / 2;

    let closestIndex = 0;
    let closestDistance = Number.POSITIVE_INFINITY;

    for (let i = 0; i < slideIds.length; i++) {
      const slideCenter = i * step + slideWidthPx / 2;
      const distance = Math.abs(viewportCenter - slideCenter);
      if (distance < closestDistance) {
        closestDistance = distance;
        closestIndex = i;
      }
    }

    if (closestIndex !== activeIndex) {
      markScrolled();
      syncingScroll.current = true;
      onActiveIndexChange(closestIndex);
      requestAnimationFrame(() => {
        syncingScroll.current = false;
      });
    }
  };

  const handleEmptyAreaTap = () => {
    if (scrolledRecently.current) return;
    onEmptyAreaTap();
  };

  const handlePhotoChange = useCallback(
    (cardId: string, photo: string | null, file?: File) => {
      savePickedPhoto(cardId, photo, file);
    },
    [savePickedPhoto],
  );

  const renderCard = (
    card: Card,
    onPhoto: (photo: string | null, file?: File) => void,
    onName: (displayName: string) => void,
    onUpdate: (data: Partial<Card>) => void,
    hint: boolean,
    onPortfolioStartBlocked?: () => void,
    sheet?: { index: number; total: number },
  ) => (
    <BusinessCard
      card={card}
      library={contactItems}
      mode={mode}
      libraryCardHeightPx={libraryCardHeightPx}
      onEmptyAreaTap={handleEmptyAreaTap}
      onPhotoChange={onPhoto}
      onDisplayNameChange={onName}
      onCardUpdate={onUpdate}
      editing={editing && card.id !== ADD_SLIDE_ID}
      fillHint={hint}
      onFill={onFill ? (zoneId, itemId) => onFill(card.id, zoneId, itemId) : undefined}
      onEdit={onEdit ? () => onEdit(card.id) : undefined}
      onAddNext={card.id === ADD_SLIDE_ID ? undefined : addNextFor?.(card)}
      composeOnMount={composeOnMount && card.id !== ADD_SLIDE_ID && cards[activeIndex]?.id === card.id}
      openZone={editing && card.id !== ADD_SLIDE_ID && cards[activeIndex]?.id === card.id ? openZone : null}
      openItemId={editing && card.id !== ADD_SLIDE_ID && cards[activeIndex]?.id === card.id ? openItemId : null}
      editFromTop={editing && card.id !== ADD_SLIDE_ID && cards[activeIndex]?.id === card.id ? editFromTop : 0}
      openAddRef={cards[activeIndex]?.id === card.id ? openAddRef : undefined}
      onComposingChange={cards[activeIndex]?.id === card.id ? onComposingChange : undefined}
      shareFootnote={card.id === ADD_SLIDE_ID ? undefined : footnoteFor(card)}
      onPortfolioStartBlocked={onPortfolioStartBlocked}
      sheetIndex={isBrowse ? sheet?.index : undefined}
      sheetTotal={isBrowse ? sheet?.total : undefined}
      sheetMark={isBrowse ? passMarks?.[card.id] : undefined}
      folded={foldFor(cards.indexOf(card))}
      onFoldToggle={cards[activeIndex]?.id === card.id ? onFoldToggle : undefined}
    />
  );

  const renderSlide = (slideId: string, index: number) => {
    if (slideId === ADD_SLIDE_ID) {
      return (
        <AddPortfolioSlide
          portfolioLimit={portfolioLimit}
          onShow={onActiveIndexChange}
          active={index === activeIndex}
          frameTopPx={addFrameTopPx}
        />
      );
    }

    const card = cards[index]!;
    return renderCard(
      card,
      (photo, file) => handlePhotoChange(card.id, photo, file),
      (displayName) => onUpdateCard(card.id, { displayName }),
      (data) => onUpdateCard(card.id, data),
      fillHint && index === 0,
      undefined,
      { index: index + 1, total: sheetTotalCount },
    );
  };

  if (slideIds.length === 0 || (!activeCard && !canAddCard)) return null;

  if (!multiSlide) {
    if (!activeCard) return null;
    return (
      <BusinessCard
        card={activeCard}
        library={contactItems}
        mode={mode}
        libraryCardHeightPx={libraryCardHeightPx}
        onEmptyAreaTap={handleEmptyAreaTap}
        onPhotoChange={(photo, file) => handlePhotoChange(activeCard.id, photo, file)}
        onDisplayNameChange={(displayName) => onUpdateCard(activeCard.id, { displayName })}
        onCardUpdate={(data) => onUpdateCard(activeCard.id, data)}
        editing={editing}
        fillHint={fillHint && activeIndex === 0}
        onFill={onFill ? (zoneId, itemId) => onFill(activeCard.id, zoneId, itemId) : undefined}
        onEdit={onEdit ? () => onEdit(activeCard.id) : undefined}
        onAddNext={addNextFor?.(activeCard)}
        composeOnMount={composeOnMount}
        openZone={editing ? openZone : null}
        openItemId={editing ? openItemId : null}
        editFromTop={editing ? editFromTop : 0}
        openAddRef={openAddRef}
        onComposingChange={onComposingChange}
        shareFootnote={footnoteFor(activeCard)}
        sheetIndex={isBrowse ? 1 : undefined}
        sheetTotal={isBrowse ? sheetTotalCount : undefined}
        sheetMark={isBrowse ? passMarks?.[activeCard.id] : undefined}
        folded={foldFor(activeIndex)}
        onFoldToggle={onFoldToggle}
      />
    );
  }

  if (slideWidthPx === 0) {
    return (
      <div className="h-full overflow-hidden">
        <div ref={scrollRef} className="compass-carousel h-full" aria-hidden />
      </div>
    );
  }

  return (
    <div className="relative h-full overflow-hidden">
      {pullLabel ? (
        <p
          ref={pullLabelRef}
          className="pointer-events-none absolute top-1/2 z-[-1] whitespace-nowrap t-caps text-[var(--grey)]"
          style={{
            left: "calc(var(--gutter) / 2)",
            transform: "translate(-50%, -50%) rotate(-90deg)",
          }}
        >
          Hold to add contact
        </p>
      ) : null}
      <div
        ref={scrollRef}
        className={cn(
          "compass-carousel h-full snap-x snap-mandatory overflow-x-auto overflow-y-hidden",
          cardLiftPx > 0 ? "bg-transparent" : "bg-background",
          isBrowse && "compass-carousel-editorial",
        )}
        style={pullLabel ? { backgroundColor: "transparent" } : undefined}
        onScroll={handleScroll}
      >
        <div className="flex h-full" style={{ gap: slideGapPx }}>
          {slideIds.map((slideId, index) => (
            <div
              key={slideId}
              className={cn(
                "compass-carousel-slide relative h-full shrink-0 snap-center overflow-hidden",
                !isBrowse && "min-w-0",
                editing && index !== activeIndex && "pointer-events-none",
              )}
              style={
                isBrowse
                  ? { width: slideWidthPx }
                  : { width: slideWidthPx, minWidth: slideWidthPx, maxWidth: slideWidthPx }
              }
            >
              {holdCardLift && slideId !== ADD_SLIDE_ID ? (
                <div
                  className="absolute inset-x-0 bottom-0 transition-[top] duration-[460ms] ease-out motion-reduce:transition-none"
                  style={{ top: cardLiftPx }}
                >
                  <div className="h-full w-full">{renderSlide(slideId, index)}</div>
                </div>
              ) : (
                renderSlide(slideId, index)
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
});

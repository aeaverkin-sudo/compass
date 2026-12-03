"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { PhotoSlotPicker } from "@landing/components/photo-slot-picker";
import { EntryName } from "@/app/create/entry-name";
import { EntryZones, type EntryZonesHandle } from "@/app/create/entry-zones";
import { MarkPlus } from "@/shared/components/mark-plus";
import { TapButton } from "@/shared/components/tap-button";
import { bindKeyboardLift } from "@/shared/hooks/use-keyboard-lift";
import { uploadAttachment } from "@/shared/services/attachment-upload";
import { warmImage } from "@/shared/services/card-photo";
import { isContactFilled } from "@/shared/services/contact-item";
import { useAppStore } from "@/shared/store/app-store";
import { addSlideFromAccount, rememberAddSlideFromAccount } from "./add-slide-origin";

type AddPlace = ReturnType<EntryZonesHandle["place"]>;

type AddDraft = {
  name: string;
  photo: { file: File; dataUrl: string } | null;
  place: AddPlace | null;
  cardId: string | null;
  placed: string[];
  rowItems: [string, string][];
};

/** This tab only. A reload or closing the app drops it. Back keeps it. No clock. */
let addDraft: AddDraft | null = null;
let addDraftMuted = false;
let addSlideWanted = false;

function rememberAddDraft(patch: Partial<AddDraft>) {
  if (addDraftMuted) return;
  addDraft = {
    name: "",
    photo: null,
    place: null,
    cardId: null,
    placed: [],
    rowItems: [],
    ...addDraft,
    ...patch,
  };
}

function clearAddDraft() {
  addDraft = null;
  addDraftMuted = true;
}

/** A name, a photo, or any line. An empty place written on open does not count. */
function draftHasContent(draft: AddDraft | null) {
  if (!draft) return false;
  if (draft.name.trim() || draft.photo || draft.cardId) return true;
  if (draft.placed.length > 0 || draft.rowItems.length > 0) return true;
  const place = draft.place;
  if (!place) return false;
  if (place.editText.trim() || place.seedText.trim()) return true;
  if (place.picked && place.picked.length > 0) return true;
  return place.zones.some((zone) => zone.rows.some((row) => row.value.trim().length > 0));
}

/** Back from the form opened on the plus frame. Account's own back is left alone. */
let closeFormToPlus: (() => boolean) | null = null;

export function retreatAddForm(): boolean {
  return closeFormToPlus?.() ?? false;
}

/** Account asks the deck to open on the add slide. The deck consumes this once. */
export function requestAddSlide(scrollTop: number) {
  addSlideWanted = true;
  rememberAddSlideFromAccount(scrollTop);
}

/** True once, after Account asked and the portfolio limit is already known. */
export function consumeAddSlideRequest(): boolean {
  if (!addSlideWanted) return false;
  addSlideWanted = false;
  return true;
}

function readFile(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("file"));
    };
    reader.onerror = () => reject(reader.error ?? new Error("file"));
    reader.readAsDataURL(file);
  });
}

/**
 * The add slide. Text stays in this tab until Create or a reload.
 * A failed save keeps it and the card id, so the next Create finishes the same card.
 */
export function AddPortfolioSlide({
  portfolioLimit,
  locked,
  onBlocked,
  onShow,
  active = false,
  frameTopPx = 0,
}: {
  portfolioLimit: number | null;
  locked?: boolean;
  onBlocked?: () => void;
  /** Bring the add slide back into view after a failed save. */
  onShow: (index: number) => void;
  /** The slide just became the one on screen. */
  active?: boolean;
  /** The add column starts this far below the top of the white area. */
  frameTopPx?: number;
}) {
  const zonesRef = useRef<EntryZonesHandle>(null);
  const creating = useRef(false);
  const saved = addDraft;
  const cardId = useRef<string | null>(saved?.cardId ?? null);
  const placed = useRef(new Set(saved?.placed ?? []));
  const rowItems = useRef(new Map(saved?.rowItems ?? []));
  const [name, setName] = useState(saved?.name ?? "");
  const [photo, setPhoto] = useState<{ file: File; dataUrl: string } | null>(saved?.photo ?? null);
  const [nameMarked, setNameMarked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const wasActive = useRef(false);
  const draftReady = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef(name);
  const photoRef = useRef(photo);
  nameRef.current = name;
  photoRef.current = photo;
  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    return bindKeyboardLift(node);
  }, [formKey]);
  useEffect(() => {
    return () => {
      if (addDraftMuted || creating.current) return;
      const place = zonesRef.current?.place();
      rememberAddDraft({
        name: nameRef.current,
        photo: photoRef.current,
        ...(place ? { place } : {}),
        cardId: cardId.current,
        placed: [...placed.current],
        rowItems: [...rowItems.current],
      });
    };
  }, []);
  useLayoutEffect(() => {
    if (!active) {
      wasActive.current = false;
      return;
    }
    if (wasActive.current) return;
    wasActive.current = true;
    setFormOpen(draftHasContent(addDraft) || addSlideFromAccount());
  }, [active]);
  useLayoutEffect(() => {
    if (!formOpen) return;
    addDraftMuted = false;
    draftReady.current = true;
    const place = addDraft?.place;
    if (place) zonesRef.current?.restore(place);
  }, [formKey, formOpen]);
  useEffect(() => {
    closeFormToPlus = () => {
      if (!formOpen || addSlideFromAccount()) return false;
      setFormOpen(false);
      return true;
    };
    return () => {
      closeFormToPlus = null;
    };
  }, [formOpen]);

  const create = async () => {
    if (locked) {
      onBlocked?.();
      return;
    }
    if (busy || creating.current) return;
    const active = document.activeElement;
    const zones = zonesRef.current;
    if (!zones) return;
    zones.commitOpen();
    if (active instanceof HTMLElement) flushSync(() => active.blur());
    const nameMissing = !name.trim();
    setNameMarked(nameMissing);
    const first = zones.markProblems();
    if (nameMissing || first) {
      if (first) {
        const mark = first;
        requestAnimationFrame(() => {
          const root = scrollRef.current;
          const target = !root
            ? null
            : mark.startsWith("seed:")
              ? root.querySelector(`[data-entry-seed="${CSS.escape(mark.slice(5))}"]`)
              : root.querySelector(`[data-entry-row="${CSS.escape(mark)}"]`);
          target?.scrollIntoView({ block: "center" });
        });
      }
      return;
    }

    creating.current = true;
    setBusy(true);
    setError(null);
    try {
      let id = cardId.current;
      const existing = id ? useAppStore.getState().cards.find((card) => card.id === id) : undefined;
      if (!existing) {
        if (portfolioLimit === null) {
          setError("Could not save this portfolio. Try again.");
          return;
        }
        const before = useAppStore.getState().cards.length;
        useAppStore.getState().updateSecondCardDraft(
          { displayName: name.trim(), photo: photo?.dataUrl },
          portfolioLimit,
        );
        const cards = useAppStore.getState().cards;
        const created = cards.length === before + 1 ? cards[cards.length - 1] : undefined;
        if (!created) {
          setError("Could not save this portfolio. Try again.");
          return;
        }
        id = created.id;
        cardId.current = id;
      } else if (existing.displayName !== name.trim() || (photo && existing.photo !== photo.dataUrl)) {
        useAppStore.getState().updateCard(id!, {
          displayName: name.trim(),
          ...(photo ? { photo: photo.dataUrl } : {}),
        });
      }

      if (photo) {
        const ready = await uploadAttachment({ file: photo.file, kind: "card-photo", cardId: id! });
        const current = useAppStore.getState().cards.find((card) => card.id === id);
        if (current?.photo === photo.dataUrl) {
          const cardId = id!;
          useAppStore.getState().updateCard(cardId, { photoAttachmentId: ready.attachmentId });
          void warmImage(`/f/${ready.attachmentId}`).then(() => {
            const latest = useAppStore.getState().cards.find((card) => card.id === cardId);
            if (latest?.photo !== photo.dataUrl || latest.photoAttachmentId !== ready.attachmentId) return;
            useAppStore.getState().updateCard(cardId, { photo: undefined });
          });
        }
      }

      const store = useAppStore.getState();
      for (const pick of zones.picks()) {
        if (placed.current.has(pick.id)) continue;
        store.addItemToCard(id!, pick.id, pick.zoneId);
        placed.current.add(pick.id);
      }
      for (const zone of zones.lines()) {
        for (const row of zone.rows) {
          if (placed.current.has(row.key)) continue;
          if (row.itemId) {
            if (row.onCard !== false) store.addItemToCard(id!, row.itemId, zone.id);
            placed.current.add(row.key);
            continue;
          }
          const itemId = store.addContactItem();
          if (!itemId) throw new Error("save");
          if (row.file) {
            const dataUrl = await readFile(row.file);
            const saved = store.updateContactItemAttachment(id!, itemId, row.file, dataUrl);
            if (!saved.ok) {
              store.deleteContactItem(itemId);
              throw new Error("save");
            }
          } else {
            store.updateContactItem(itemId, { value: row.value });
            const item = useAppStore.getState().contactItems.find((entry) => entry.id === itemId);
            if (!item || !isContactFilled(item)) {
              store.deleteContactItem(itemId);
              throw new Error("save");
            }
          }
          if (row.onCard !== false) store.addItemToCard(id!, itemId, zone.id);
          else store.setItemZone(id!, itemId, zone.id);
          rowItems.current.set(row.key, itemId);
          placed.current.add(row.key);
        }
      }

      const filled = zones.snapshot();
      const live = useAppStore.getState();
      for (const zone of filled) {
        const title = zone.title.trim();
        if (title) live.setRubricLabel(id!, zone.id, title);
      }
      live.setCardRubricOrder(
        id!,
        filled.map((zone) => zone.id),
      );
      const header = zones.headerKey();
      const headerItemId = header ? rowItems.current.get(header) : undefined;
      const headerTitle = header
        ? filled.flatMap((zone) => zone.rows).find((row) => row.key === header)?.value.trim()
        : "";
      if (headerItemId && headerTitle) {
        live.updateCard(id!, { headerItemId, title: headerTitle });
      }

      cardId.current = null;
      placed.current = new Set();
      rowItems.current = new Map();
      clearAddDraft();
      setName("");
      setPhoto(null);
      setNameMarked(false);
      setFormKey((key) => key + 1);
    } catch {
      setError("Could not save this portfolio. Try again.");
      onShow(useAppStore.getState().cards.length);
    } finally {
      creating.current = false;
      setBusy(false);
      if (!addDraftMuted) {
        rememberAddDraft({
          cardId: cardId.current,
          placed: [...placed.current],
          rowItems: [...rowItems.current],
        });
      }
    }
  };

  if (!formOpen) {
    return (
      <div className="flex h-full items-center justify-center">
        <TapButton
          style={{ transform: `translateY(${-frameTopPx / 2}px)` }}
          data-no-swipe
          aria-label="Create portfolio"
          onTap={() => setFormOpen(true)}
          className="flex size-11 items-center justify-center border-0 bg-transparent p-0 text-[var(--ink)]"
        >
          <MarkPlus size={23} />
        </TapButton>
      </div>
    );
  }

  return (
    <div
      key={formKey}
      ref={scrollRef}
      className="compass-card-scroll h-full overflow-y-auto px-[var(--gutter)] pt-[30px]"
    >
      <div className="min-h-[calc(100%+1px)]">
      <div className="flex items-stretch gap-3" style={{ height: 128 }}>
        <div className="relative shrink-0">
          <PhotoSlotPicker
            photo={photo?.dataUrl ?? null}
            onPhotoChange={(dataUrl, file) => {
              if (locked) {
                onBlocked?.();
                return;
              }
              const next = dataUrl && file ? { file, dataUrl } : null;
              setPhoto(next);
              rememberAddDraft({ photo: next });
            }}
            sizePx={128}
            borderRadiusPx={0}
            photoLook="shadow"
            surfaceClassName="bg-white"
          />
        </div>
        <EntryName
          value={name}
          live
          marked={nameMarked && !name.trim()}
          onChange={(next) => {
            if (locked) {
              onBlocked?.();
              return;
            }
            setNameMarked(false);
            setName(next);
            rememberAddDraft({ name: next });
          }}
          onTouch={() => {
            if (locked) onBlocked?.();
          }}
        />
      </div>
      <EntryZones
        ref={zonesRef}
        onChange={() => {
          if (!draftReady.current) return;
          const place = zonesRef.current?.place();
          if (place) rememberAddDraft({ place });
        }}
      />
      <div className="flex justify-center pt-[18px] pb-[max(24px,env(safe-area-inset-bottom))]">
        <TapButton
          type="button"
          onTap={() => void create()}
          disabled={busy}
          className="press inline-flex items-center border-0 bg-white px-[21.6px] py-[10.8px] t-caps text-[var(--ink)] shadow-[0_2px_8px_rgba(17,17,17,0.16)] disabled:text-[var(--grey)]"
        >
          {busy ? "Creating…" : "Create portfolio"}
        </TapButton>
      </div>
      {error ? <p className="m-0 pb-6 t-meta text-[var(--ink)]">{error}</p> : null}
      </div>
    </div>
  );
}

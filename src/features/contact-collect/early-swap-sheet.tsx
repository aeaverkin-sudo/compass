"use client";

import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Check, X } from "lucide-react";
import { acceptEarlyOpen, earlySwapStillCurrent, type EarlySwapKey } from "@/features/contact-collect/early-swap";
import { keptSwapCard, lineSwapAddress, swapCardOffered, type EarlyChannel } from "@/features/contact-collect/pushback";
import { cardPhotoSrc } from "@/shared/services/card-photo";
import { useCardsHydrated } from "@/shared/hooks/use-cards-hydrated";
import { useAppStore } from "@/shared/store/app-store";

export type EarlySwapCard = { id: string; name: string; photo: string | null };

function useEarlyPortfolios() {
  const cards = useAppStore((state) => state.cards);
  const ready = useCardsHydrated();
  const offered = cards.flatMap((card) => {
    if (!swapCardOffered(card)) return [];
    const name = card.displayName.trim();
    return [{ id: card.id, name, photo: cardPhotoSrc(card) }];
  });
  return { ready, cards: offered };
}

export function EarlySwapPanel({
  channel,
  cards,
  cardsReady,
  selectedId,
  linkReady,
  preparing,
  error,
  canRetry,
  onSelect,
  onRetry,
  onSwap,
}: {
  channel: EarlyChannel;
  cards: readonly EarlySwapCard[];
  cardsReady: boolean;
  selectedId: string | null;
  linkReady: boolean;
  preparing: boolean;
  error: string | null;
  canRetry: boolean;
  onSelect: (cardId: string) => void;
  onRetry: () => void;
  onSwap: () => void;
}) {
  const via = channel === "telegram" ? "VIA TELEGRAM" : "VIA WHATSAPP";
  return (
    <div className="flex max-h-[calc(100dvh-24px)] w-[290px] max-w-[calc(100vw-32px)] flex-col bg-white shadow-[0_8px_28px_rgba(17,17,17,0.16)]">
      <div className="flex shrink-0 items-center justify-between pl-4">
        <Dialog.Title className="t-caps text-[var(--ink)]">{via}</Dialog.Title>
        <Dialog.Close asChild>
          <button
            type="button"
            aria-label="Close"
            className="press flex size-11 items-center justify-center border-0 bg-transparent text-[var(--ink)] [-webkit-tap-highlight-color:transparent]"
          >
            <X className="size-4" strokeWidth={1} aria-hidden />
          </button>
        </Dialog.Close>
      </div>
      <div className="min-h-0 max-h-[min(52dvh,420px)] overflow-x-hidden overflow-y-auto overscroll-contain">
        {cardsReady && cards.length === 0 ? (
          <p className="px-4 py-6 t-meta text-[var(--grey)]">No portfolio available.</p>
        ) : (
          <div>
            {cards.map((card, index) => {
              const selected = card.id === selectedId;
              return (
                <button
                  key={card.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onSelect(card.id)}
                  className={
                    index === cards.length - 1
                      ? "flex min-h-11 w-full min-w-0 items-center gap-3 border-0 bg-transparent px-4 text-left [-webkit-tap-highlight-color:transparent]"
                      : "flex min-h-11 w-full min-w-0 items-center gap-3 border-0 border-b border-[var(--rule)] bg-transparent px-4 text-left [-webkit-tap-highlight-color:transparent]"
                  }
                >
                  {card.photo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={card.photo} alt="" className="size-6 shrink-0 object-cover" />
                  ) : (
                    <span className="size-6 shrink-0 bg-[#d9d9d9]" aria-hidden />
                  )}
                  <span className="min-w-0 flex-1 truncate t-caps text-[var(--ink)]">{card.name}</span>
                  {selected ? (
                    <Check className="size-3.5 shrink-0 text-[var(--ink)]" strokeWidth={1.5} aria-hidden />
                  ) : (
                    <span className="size-3.5 shrink-0" aria-hidden />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
      <div className="shrink-0 px-4 pt-3 pb-4">
        <button
          type="button"
          disabled={!linkReady || preparing}
          onClick={onSwap}
          className="press w-full border-0 bg-white px-4 py-3 t-caps text-[var(--ink)] shadow-[0_10px_22px_rgba(20,20,20,0.14)] disabled:text-[var(--grey)] [-webkit-tap-highlight-color:transparent]"
        >
          Swap back
        </button>
        {error ? <p className="mt-3 mb-0 t-meta text-[#E23B2F]">{error}</p> : null}
        {canRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className="mt-2 border-0 bg-transparent p-0 t-meta text-[var(--ink)] [-webkit-tap-highlight-color:transparent]"
          >
            Try again
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function EarlySwapSheet({
  open,
  ownerId,
  lineId,
  lineValue,
  channel,
  openId,
  returnFocus,
  onClose,
  onLeave,
}: {
  open: boolean;
  ownerId: string;
  lineId: string;
  lineValue: string;
  channel: EarlyChannel;
  openId: number;
  returnFocus: { current: HTMLElement | null };
  onClose: () => void;
  onLeave: (href: string) => { ok: true } | { ok: false; error: string };
}) {
  const { ready, cards } = useEarlyPortfolios();
  const offeredIds = cards.map((card) => card.id);
  const [generation, setGeneration] = useState(openId);
  const [cardId, setCardId] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [linkFor, setLinkFor] = useState("");
  const [preparing, setPreparing] = useState(false);
  const [prepareError, setPrepareError] = useState<string | null>(null);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const rawRef = useRef(lineValue);
  const requestNow = useRef<EarlySwapKey | null>(null);
  rawRef.current = lineValue;

  const soleId = offeredIds.length === 1 ? offeredIds[0] : null;
  if (open && generation !== openId) {
    setGeneration(openId);
    if (cardId) setCardId(null);
  } else if (open) {
    const kept = keptSwapCard(cardId, offeredIds);
    if (cardId && !kept) setCardId(null);
    else if (!cardId && soleId) setCardId(soleId);
  }
  const active = keptSwapCard(cardId, offeredIds);

  const address = lineSwapAddress(lineValue, channel);
  const requestKey: EarlySwapKey | null =
    open && ownerId && lineId && address && active
      ? { ownerId, lineId, address, channel, cardId: active, openId }
      : null;
  requestNow.current = requestKey;
  const keyText = requestKey
    ? `${requestKey.ownerId}\n${requestKey.lineId}\n${requestKey.address}\n${requestKey.channel}\n${requestKey.cardId}\n${requestKey.openId}`
    : "";
  if (linkFor !== keyText) {
    setLinkFor(keyText);
    setLink(null);
    setPrepareError(null);
    setLeaveError(null);
  }

  useEffect(() => {
    const started = requestNow.current;
    if (!open || !started || !keyText) {
      setPreparing(false);
      return;
    }
    const ctrl = new AbortController();
    let cancel = false;
    setPreparing(true);
    setPrepareError(null);
    const run = async () => {
      try {
        const response = await fetch("/api/external-contacts/early-swap", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          signal: ctrl.signal,
          body: JSON.stringify({ cardId: started.cardId, channel: started.channel, address: rawRef.current }),
        });
        const body = (await response.json().catch(() => null)) as { open?: unknown; error?: unknown } | null;
        if (cancel || !earlySwapStillCurrent(started, requestNow.current)) return;
        setPreparing(false);
        if (!response.ok) {
          setLink(null);
          setPrepareError(typeof body?.error === "string" ? body.error : "Could not prepare the link.");
          return;
        }
        const accepted = acceptEarlyOpen(started, requestNow.current, body?.open);
        if (!accepted) {
          setLink(null);
          setPrepareError("Could not prepare the link.");
          return;
        }
        setLink(accepted);
      } catch (caught) {
        if (cancel || (caught instanceof Error && caught.name === "AbortError")) return;
        setLink(null);
        setPrepareError("Could not prepare the link.");
        setPreparing(false);
      }
    };
    void run();
    return () => {
      cancel = true;
      ctrl.abort();
    };
  }, [open, keyText, retry]);

  const shownError = leaveError || prepareError;
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[rgba(17,17,17,0.2)]" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-1/2 left-1/2 z-50 -translate-x-1/2 -translate-y-1/2 outline-none"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            returnFocus.current?.focus();
          }}
        >
          <EarlySwapPanel
            channel={channel}
            cards={cards}
            cardsReady={ready}
            selectedId={active}
            linkReady={Boolean(link)}
            preparing={preparing}
            error={shownError}
            canRetry={Boolean(prepareError) && !preparing}
            onSelect={setCardId}
            onRetry={() => {
              setPrepareError(null);
              setRetry((current) => current + 1);
            }}
            onSwap={() => {
              if (!link || preparing) return;
              const result = onLeave(link);
              if (!result.ok) setLeaveError(result.error);
            }}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

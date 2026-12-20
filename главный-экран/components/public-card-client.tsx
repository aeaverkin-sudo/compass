"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import type { DeliveredNote } from "@/shared/services/notes-types";
import {
  peekPublicCardPdf,
  primePublicCardPdf,
  shareCardPdfIfReady,
  type CardPdfInput,
} from "@/shared/services/save-public-card-pdf";
import { AccountBand } from "@/shared/components/account-band";
import { BackButton } from "@/shared/components/back-button";
import { CardPdfSource } from "@/shared/components/card-pdf-source";
import { SkyToast } from "@/shared/components/sky-toast";
import { BusinessCard } from "@main/components/business-card";
import { CARD_TOP_TRIM_PX, RULE_GAP_PX, SCREEN_TOP_AXIS_PX } from "@main/layout";
import { HEADER_ROW_PX } from "@/shared/layout/axes";
import type { Card, ContactItem } from "@/shared/types";

/** One body line. The chevron ink ends 2.3px above its 22px box. */
const BODY_LINE_PX = 15.5 * 1.45;
const CHEVRON_INK_ABOVE_BOX_PX = 2.3;
/** Card top so the photo sits one line under the back chevron, in a tab and in the installed app. */
const CONTACT_CARD_TOP_PX =
  SCREEN_TOP_AXIS_PX +
  HEADER_ROW_PX / 2 -
  CHEVRON_INK_ABOVE_BOX_PX +
  BODY_LINE_PX -
  (RULE_GAP_PX - CARD_TOP_TRIM_PX);
const CONTACT_CARD_TOP = `calc(env(safe-area-inset-top) + ${CONTACT_CARD_TOP_PX}px)`;

type PublicCardClientProps = {
  card: Card;
  items: ContactItem[];
  publicToken: string;
  /** Opened from Network. Same card, back to the list. The sky row sits on the page. */
  inside?: boolean;
  /** In-app scan. One Save, then the person stays on this card. */
  save?: boolean;
  /** The owner deleted the profile. The book's copy, read only. */
  deleted?: boolean;
  /** Where back leads instead of Network, e.g. the event's going list. */
  backHref?: string;
  /** The note code from the address. A link sent earlier still carries it in `?n=`. */
  noteCode?: string;
  /** Bound Notes from Network. Skips the one-time consume. */
  initialNotes?: DeliveredNote[];
};

/** Keep selfie/voice bytes in this tab after the signed URL dies. */
async function materializeNotes(notes: DeliveredNote[]): Promise<DeliveredNote[]> {
  return Promise.all(
    notes.map(async (note) => {
      if (note.type === "text" || !note.url || note.url.startsWith("blob:")) return note;
      try {
        const response = await fetch(note.url);
        if (!response.ok) return note;
        const blob = await response.blob();
        return { ...note, url: URL.createObjectURL(blob), expired: false };
      } catch {
        return note;
      }
    }),
  );
}

type SaveState = "loading" | "ready" | "saved" | "own" | "busy";

function scheduleIdle(run: () => void): () => void {
  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (typeof win.requestIdleCallback === "function") {
    const id = win.requestIdleCallback(run, { timeout: 2500 });
    return () => win.cancelIdleCallback?.(id);
  }
  const id = window.setTimeout(run, 1500);
  return () => window.clearTimeout(id);
}

/**
 * SSR shows the card with empty notes. A browser then asks once for delivery.
 * Crawlers without JS leave the pending row alone.
 * Notes ride along once delivered. The received card has no share control.
 */
export function PublicCardClient({
  card,
  items,
  publicToken,
  inside = false,
  save = false,
  deleted = false,
  backHref,
  noteCode = "",
  initialNotes,
}: PublicCardClientProps) {
  const router = useRouter();
  const [notes, setNotes] = useState<DeliveredNote[]>(() => initialNotes ?? []);
  const [notesReady, setNotesReady] = useState(() => Boolean(initialNotes) || deleted || inside);
  const [saveState, setSaveState] = useState<SaveState>(save ? "loading" : "ready");
  const [notice, setNotice] = useState<string | null>(null);
  const [copyNotice, setCopyNotice] = useState<{ id: number; text: string } | null>(null);
  const copyNoticeId = useRef(0);
  const [paintPdf, setPaintPdf] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [savePdfDoor, setSavePdfDoor] = useState(false);
  const waitingRef = useRef(false);

  useEffect(() => {
    if (!initialNotes?.length) return;
    let cancelled = false;
    void materializeNotes(initialNotes).then((next) => {
      if (!cancelled) setNotes(next);
    });
    return () => {
      cancelled = true;
    };
  }, [initialNotes]);

  useEffect(() => {
    if (deleted || inside) return;
    let cancelled = false;
    const params = new URLSearchParams(window.location.search);
    const scanned = params.get("src") === "qr" || params.get("via") === "qr";
    const code = scanned ? "" : noteCode || params.get("n") || "";
    const payload: { action?: string; via?: string; n?: string } = {};
    if (scanned) {
      payload.action = "consume";
      payload.via = "qr";
    }
    if (code) payload.n = code;
    const hasBody = Object.keys(payload).length > 0;
    const deadline = Date.now() + 8000;

    const pull = async () => {
      // Guest claim cookie must exist before the burn request.
      await fetch("/api/note-guest", { method: "POST", credentials: "include" }).catch(() => undefined);
      if (cancelled) return false;
      const notesResponse = await fetch(`/api/c/${encodeURIComponent(publicToken)}/notes`, {
        method: "POST",
        credentials: "include",
        headers: hasBody ? { "Content-Type": "application/json" } : undefined,
        body: hasBody ? JSON.stringify(payload) : undefined,
      });
      let owner = false;
      let ready = true;
      if (notesResponse.ok) {
        const body = (await notesResponse.json()) as { notes?: DeliveredNote[]; owner?: boolean; ready?: boolean };
        owner = body.owner === true;
        ready = body.ready !== false;
        if (Array.isArray(body.notes) && body.notes.length > 0) {
          const held = await materializeNotes(body.notes);
          if (!cancelled) setNotes(held);
        }
      }
      if (!ready && code && Date.now() < deadline && !cancelled) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        if (!cancelled) return pull();
      }
      return owner;
    };

    void Promise.all([pull(), save ? fetch("/api/connections", { cache: "no-store" }) : Promise.resolve(null)])
      .then(async ([owner, bookResponse]) => {
        if (cancelled) return;
        let saved = false;
        if (bookResponse?.ok) {
          const book = (await bookResponse.json()) as { connections?: { savedCardToken?: string }[] };
          const rows = Array.isArray(book.connections) ? book.connections : [];
          saved = rows.some((row) => row.savedCardToken === publicToken || row.savedCardToken === card.publicToken);
        }
        if (save) setSaveState(owner ? "own" : saved ? "saved" : "ready");
      })
      .catch(() => {
        if (save) setSaveState((state) => (state === "loading" ? "ready" : state));
      })
      .finally(() => {
        if (!cancelled) setNotesReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [deleted, inside, save, publicToken, card.publicToken, noteCode]);

  const pdfInput = (): CardPdfInput => ({
    cardId: card.id,
    publicToken,
    displayName: card.displayName,
    notes,
  });

  /** After first paint / idle: build the PDF so the first Get PDF tap can share sync. */
  useEffect(() => {
    if (inside || !notesReady) return;
    let cancelled = false;
    const cancelIdle = scheduleIdle(() => {
      if (cancelled) return;
      setPaintPdf(true);
      void primePublicCardPdf({
        cardId: card.id,
        publicToken,
        displayName: card.displayName,
        notes,
      }).catch(() => undefined);
    });
    return () => {
      cancelled = true;
      cancelIdle();
    };
  }, [inside, notesReady, card.id, card.displayName, publicToken, notes]);

  const openSavePdfDoor = () => {
    setPreparing(false);
    setNotice(null);
    setSavePdfDoor(true);
  };

  const preparePdf = () => {
    setPaintPdf(true);
    void primePublicCardPdf(pdfInput()).catch(() => undefined);
  };

  /** Must stay sync until `navigator.share` — no await before the handoff. */
  const onPdfTap = () => {
    const input = pdfInput();
    preparePdf();
    if (shareCardPdfIfReady(input, { onShareFailed: openSavePdfDoor })) {
      setPreparing(false);
      setSavePdfDoor(false);
      return;
    }
    setSavePdfDoor(false);
    setPreparing(true);
    if (waitingRef.current) return;
    waitingRef.current = true;
    void primePublicCardPdf(input)
      .then(() => {
        waitingRef.current = false;
        if (peekPublicCardPdf(input)) openSavePdfDoor();
        else setPreparing(false);
      })
      .catch(() => {
        waitingRef.current = false;
        setPreparing(false);
      });
  };

  const onSavePdfDoorTap = () => {
    const input = pdfInput();
    if (shareCardPdfIfReady(input, { onShareFailed: openSavePdfDoor })) {
      setSavePdfDoor(false);
    }
  };

  const keep = async () => {
    if (saveState !== "ready") return;
    setSaveState("busy");
    const post = () =>
      fetch("/api/network/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: publicToken }),
      });
    const apply = (response: Response) => {
      if (response.status === 401) {
        router.push(`/create?card=${encodeURIComponent(publicToken)}&pick=1`);
        setSaveState("ready");
        return "stop" as const;
      }
      if (response.status === 409) {
        setSaveState("own");
        return "stop" as const;
      }
      if (!response.ok) return "again" as const;
      setSaveState("saved");
      setNotice("Saved to your network");
      return "stop" as const;
    };
    try {
      let outcome = apply(await post());
      if (outcome === "again") {
        await new Promise((resolve) => window.setTimeout(resolve, 1500));
        outcome = apply(await post());
        if (outcome === "again") setSaveState("ready");
      }
    } catch {
      try {
        await new Promise((resolve) => window.setTimeout(resolve, 1500));
        const outcome = apply(await post());
        if (outcome === "again") setSaveState("ready");
      } catch {
        setSaveState("ready");
      }
    }
  };

  const sheet = (sidePad: boolean) => (
    <BusinessCard
      card={card}
      library={items}
      mode="browse"
      readOnly
      deliveredNotes={notes}
      sidePad={sidePad}
      emptyPhotoShadow={inside}
      onCopyContact={
        inside
          ? undefined
          : (ok) => {
              copyNoticeId.current += 1;
              setCopyNotice({ id: copyNoticeId.current, text: ok ? "Copied" : "Could not copy" });
            }
      }
    />
  );

  const pdfSheets = paintPdf ? (
    <CardPdfSource
      key={`${publicToken}:${notes.map((note) => `${note.id}:${note.content}`).join("|")}`}
      input={pdfInput()}
      epoch={0}
    >
      {(mask) => (
        <BusinessCard pdf pdfMask={mask} readOnly card={card} library={items} mode="browse" deliveredNotes={notes} />
      )}
    </CardPdfSource>
  ) : null;

  if (inside && !save) {
    return (
      <div className="contact-card relative h-full min-h-0 bg-white" style={{ "--card-frame-top": CONTACT_CARD_TOP } as CSSProperties}>
        {notice ? <SkyToast key={notice} text={notice} onDone={() => setNotice(null)} /> : null}
        <BackButton
          fallbackHref={backHref ?? "/network"}
          onBack={() => router.push(backHref ?? "/network")}
        />
        <div
          className="absolute"
          style={{ top: CONTACT_CARD_TOP, bottom: deleted ? 48 : 0, left: "var(--gutter)", right: "var(--gutter)" }}
        >
          {sheet(false)}
        </div>
        {deleted ? (
          <div className="absolute inset-x-0 bottom-0 px-[var(--gutter)] pb-[max(12px,env(safe-area-inset-bottom))]">
            <p className="mb-0 text-center t-body text-[var(--grey)]">Profile deleted</p>
          </div>
        ) : null}
      </div>
    );
  }

  if (inside) {
    return (
      <div
        className="card-scroll-spring flex h-full min-h-0 flex-col bg-white"
        style={
          {
            "--card-frame-top": "84px",
            paddingBottom: "calc(72px + env(safe-area-inset-bottom))",
          } as CSSProperties
        }
      >
        {notice ? <SkyToast key={notice} text={notice} onDone={() => setNotice(null)} /> : null}
        <BackButton
          fallbackHref={backHref ?? "/network"}
          onBack={() => router.push(backHref ?? "/network")}
        />
        <div className="relative min-h-0 flex-1">
          <div className="absolute inset-x-0 top-[84px] bottom-0">{sheet(true)}</div>
        </div>
        <SaveBar state={saveState} onSave={() => void keep()} />
      </div>
    );
  }

  return (
    <div
      className="compass-main fixed inset-x-0 top-0 flex h-svh flex-col overflow-hidden bg-white"
      style={{ "--card-frame-top": "0px" } as CSSProperties}
    >
      {notice ? <SkyToast key={notice} text={notice} onDone={() => setNotice(null)} /> : null}
      {copyNotice ? (
        <SkyToast key={copyNotice.id} text={copyNotice.text} onDone={() => setCopyNotice(null)} />
      ) : null}
      {preparing ? (
        <p className="pointer-events-none fixed top-1/2 left-1/2 z-40 max-w-[280px] -translate-x-1/2 -translate-y-1/2 bg-sky px-5 py-4 text-center t-body text-[var(--ink)]">
          Preparing PDF…
        </p>
      ) : null}
      {savePdfDoor ? (
        <div className="fixed top-1/2 left-1/2 z-40 max-w-[280px] -translate-x-1/2 -translate-y-1/2 bg-sky px-5 py-4 text-center">
          <button
            type="button"
            className="t-caps text-[var(--ink)] outline-none"
            onClick={onSavePdfDoorTap}
          >
            SAVE PDF
          </button>
        </div>
      ) : null}
      {pdfSheets}
      <div
        className="card-scroll-spring min-h-0 flex-1 overflow-hidden"
        style={{ paddingLeft: "var(--gutter)", paddingRight: "var(--gutter)" }}
      >
        {sheet(false)}
      </div>
      <AccountBand
        token={card.publicToken}
        onPreparePdf={preparePdf}
        onPdf={onPdfTap}
      />
    </div>
  );
}

function SaveBar({ state, onSave }: { state: SaveState | "deleted"; onSave: () => void }) {
  return (
    <div
      className="fixed inset-x-0 bottom-0 z-30 px-[var(--gutter)]"
      style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}
    >
      {state === "deleted" ? (
        <p className="mb-0 text-center t-body text-[var(--grey)]">Profile deleted</p>
      ) : state === "own" ? (
        <p className="mb-0 text-center t-body text-[var(--ink)]">This is your card</p>
      ) : state === "saved" ? (
        <p className="mb-0 bg-sky py-3 text-center t-caps text-[var(--ink)]">Saved</p>
      ) : state === "loading" ? null : (
        <button
          type="button"
          disabled={state === "busy"}
          onClick={onSave}
          className="press w-full border-0 bg-sky py-3 t-caps text-[var(--ink)] [-webkit-tap-highlight-color:transparent]"
        >
          Connect
        </button>
      )}
    </div>
  );
}

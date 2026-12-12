import type { EarlyChannel } from "@/features/contact-collect/pushback";

/** One prepare belongs to one owner, line, number, channel, portfolio, and opening. */
export type EarlySwapKey = {
  ownerId: string;
  lineId: string;
  address: string;
  channel: EarlyChannel;
  cardId: string;
  openId: number;
};

export function earlySwapStillCurrent(started: EarlySwapKey, current: EarlySwapKey | null) {
  if (!current) return false;
  return (
    started.ownerId === current.ownerId &&
    started.lineId === current.lineId &&
    started.address === current.address &&
    started.channel === current.channel &&
    started.cardId === current.cardId &&
    started.openId === current.openId
  );
}

/** A messenger link for this number. Anything else is dropped, including a late reply. */
export function acceptEarlyOpen(started: EarlySwapKey, current: EarlySwapKey | null, open: unknown): string | null {
  if (!earlySwapStillCurrent(started, current)) return null;
  if (typeof open !== "string" || !open || open.length > 4000) return null;
  let url: URL;
  try {
    url = new URL(open);
  } catch {
    return null;
  }
  if (url.username || url.password || url.hash) return null;
  if (started.channel === "whatsapp") {
    if (url.origin !== "https://wa.me") return null;
    if (url.pathname.replace(/^\//, "") !== started.address) return null;
  } else if (url.origin !== "https://t.me") {
    return null;
  } else if (decodeURIComponent(url.pathname.replace(/^\//, "")) !== started.address) {
    return null;
  }
  return open;
}

/** The live line still matches the link. The window's card check is separate. */
export function earlyLinkMatches(channel: EarlyChannel, address: string, open: string) {
  const key: EarlySwapKey = { ownerId: "", lineId: "", address, channel, cardId: "", openId: 0 };
  return acceptEarlyOpen(key, key, open) === open;
}

/** The photo that may be written into the draft. A failed pick is not the previous one. */
export type DraftPhotoPhase =
  | { status: "empty" }
  | { status: "pending"; ticket: number }
  | { status: "ready"; ticket: number; photo: string }
  | { status: "failed"; ticket: number };

export function storedDraftPhoto(photo: string | null, ticket = 0): DraftPhotoPhase {
  if (photo?.startsWith("data:image/")) return { status: "ready", ticket, photo };
  return { status: "empty" };
}

export function pickDraftPhoto(ticket: number): DraftPhotoPhase {
  return { status: "pending", ticket };
}

export function clearDraftPhoto(): DraftPhotoPhase {
  return { status: "empty" };
}

/** Only the prepare that is still the current pick can settle it. */
export function settleDraftPhoto(current: DraftPhotoPhase, ticket: number, stored: string | null): DraftPhotoPhase {
  if (current.status !== "pending" || current.ticket !== ticket) return current;
  if (!stored?.startsWith("data:image/")) return { status: "failed", ticket };
  return { status: "ready", ticket, photo: stored };
}

export function earlySwapBlocked(input: { busy: boolean; uploading: boolean; navigating: boolean }) {
  return input.busy || input.uploading || input.navigating;
}

/**
 * Open the messenger only when Save is idle and the current photo is ready.
 * Commit runs after those checks, so a busy save or a failed pick does not write the draft.
 */
export function planEarlyLeave(input: {
  href: string | null;
  busy: boolean;
  uploading: boolean;
  navigating: boolean;
  photo: DraftPhotoPhase;
  commit: (photo: string | null) => { ok: true; payload: string } | { ok: false };
}): { leave: false; error: string } | { leave: true; href: string; payload: string } {
  if (earlySwapBlocked(input)) return { leave: false, error: "Save is still finishing." };
  if (!input.href) return { leave: false, error: "Could not prepare the link." };
  if (input.photo.status === "pending") return { leave: false, error: "The photo is still saving." };
  if (input.photo.status === "failed") return { leave: false, error: "The photo could not be saved." };
  const photo = input.photo.status === "ready" ? input.photo.photo : null;
  const saved = input.commit(photo);
  if (!saved.ok) return { leave: false, error: "Could not keep this draft." };
  return { leave: true, href: input.href, payload: saved.payload };
}

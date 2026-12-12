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

/** Leave only with a ready link, a finished photo, and a verified draft. */
export function earlyLeaveDecision(input: {
  href: string | null;
  photoPending: boolean;
  draftSaved: boolean;
}): { leave: false; error: string } | { leave: true; href: string } {
  if (!input.href) return { leave: false, error: "Could not prepare the link." };
  if (input.photoPending) return { leave: false, error: "The photo is still saving." };
  if (!input.draftSaved) return { leave: false, error: "Could not keep this draft." };
  return { leave: true, href: input.href };
}

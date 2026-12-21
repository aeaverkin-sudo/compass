import { pushTargets, swapCardOffered } from "@/features/contact-collect/pushback";
import type { ExternalLine } from "@/features/contact-collect/types";

const CONTACT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The id handed over once after New contact. Anything else is ignored. */
export function shareBackContactId(value: string | null | undefined) {
  const id = value?.trim() ?? "";
  return CONTACT_ID.test(id) ? id : null;
}

/** Show SHARE BACK only for the contact just saved, and only when Swap can actually be offered. */
export function shareBackVisible(input: {
  offerId: string | null;
  contactId: string;
  collected?: boolean;
  pushed?: boolean;
  lines?: ExternalLine[];
  listReady: boolean;
  cardsReady: boolean;
  cards: readonly { displayName: string; status: string; isPublic?: boolean }[];
}) {
  if (!input.listReady || !input.cardsReady || !input.offerId) return false;
  if (input.contactId !== input.offerId) return false;
  if (input.collected !== true || input.pushed === true) return false;
  if (pushTargets(input.lines ?? []).length === 0) return false;
  return input.cards.some((card) => swapCardOffered(card));
}

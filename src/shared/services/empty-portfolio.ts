import type { Card } from "@/shared/types";

/** No name, no photo, no lines. This is not a portfolio yet, so the deck does not draw it. */
export function isEmptyPortfolioShell(
  card: Pick<Card, "displayName" | "photo" | "photoAttachmentId" | "contactItemIds">,
): boolean {
  return !card.displayName.trim() && !card.photo && !card.photoAttachmentId && card.contactItemIds.length === 0;
}

/** Index in the deck that skips empty shells. A shell lands on the next real card, or the add slide. */
export function shownIndexFor(cards: readonly Card[], shown: readonly Card[], browseIndex: number): number {
  if (browseIndex >= cards.length) return shown.length;
  const current = cards[browseIndex];
  if (current && !isEmptyPortfolioShell(current)) {
    const index = shown.findIndex((card) => card.id === current.id);
    if (index >= 0) return index;
  }
  for (let i = browseIndex + 1; i < cards.length; i += 1) {
    const card = cards[i];
    if (!card || isEmptyPortfolioShell(card)) continue;
    const index = shown.findIndex((entry) => entry.id === card.id);
    if (index >= 0) return index;
  }
  for (let i = browseIndex - 1; i >= 0; i -= 1) {
    const card = cards[i];
    if (!card || isEmptyPortfolioShell(card)) continue;
    const index = shown.findIndex((entry) => entry.id === card.id);
    if (index >= 0) return index;
  }
  return shown.length;
}

/** Map a deck index back onto the full list. The add slide is past the last stored card. */
export function fullIndexFor(cards: readonly Card[], shown: readonly Card[], shownIndex: number): number {
  if (shownIndex >= shown.length) return cards.length;
  const id = shown[shownIndex]?.id;
  if (!id) return cards.length;
  const index = cards.findIndex((card) => card.id === id);
  return index < 0 ? cards.length : index;
}

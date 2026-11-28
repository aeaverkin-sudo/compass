/** How long a deleted portfolio id is remembered on this device. */
export const DELETED_CARD_HOLD_MS = 30 * 24 * 60 * 60 * 1000;

export type DeletedCard = {
  id: string;
  deletedAt: string;
};

function ageMs(deletedAt: string, now: number) {
  const age = now - Date.parse(deletedAt);
  return Number.isFinite(age) ? age : DELETED_CARD_HOLD_MS;
}

/** Ids deleted here and not yet expired. An unsaved portfolio is not in this set. */
export function forgottenCardIds(list: readonly DeletedCard[], now: number): Set<string> {
  const ids = new Set<string>();
  for (const row of list) {
    if (ageMs(row.deletedAt, now) < DELETED_CARD_HOLD_MS) ids.add(row.id);
  }
  return ids;
}

/** Remember a delete, and drop records older than the hold. */
export function forgetCard(list: readonly DeletedCard[], id: string, now: number): DeletedCard[] {
  const next = list.filter((row) => row.id !== id && ageMs(row.deletedAt, now) < DELETED_CARD_HOLD_MS);
  next.push({ id, deletedAt: new Date(now).toISOString() });
  return next;
}

/**
 * Drop a record once the server has no such row, or once it is older than the hold.
 * A young id that is still on the server stays, so a delete that has not landed is not forgotten.
 */
export function pruneDeletedCards(
  list: readonly DeletedCard[],
  now: number,
  remoteIds: ReadonlySet<string>,
): DeletedCard[] {
  return list.filter((row) => ageMs(row.deletedAt, now) < DELETED_CARD_HOLD_MS && remoteIds.has(row.id));
}

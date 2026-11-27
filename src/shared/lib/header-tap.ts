/** Same wait and span as the section-list double tap. */
export const HEADER_TAP_WAIT_MS = 250;
export const HEADER_TAP_SPAN_PX = 30;

export type HeaderTap = { at: number; x: number; y: number };

/** A second tap close enough and soon enough is one double tap. */
export function secondTapWithin(
  first: HeaderTap | null,
  next: HeaderTap,
  waitMs = HEADER_TAP_WAIT_MS,
  spanPx = HEADER_TAP_SPAN_PX,
): boolean {
  if (!first || next.at < first.at) return false;
  const distance = Math.hypot(next.x - first.x, next.y - first.y);
  return next.at - first.at <= waitMs && distance <= spanPx;
}

/**
 * Empty photo. The picker opens only after the wait with no second tap.
 * A second tap inside the wait cancels it.
 */
export function emptyPhotoDecision(input: {
  first: HeaderTap;
  second: HeaderTap | null;
  now: number;
  waitMs?: number;
  spanPx?: number;
}): "wait" | "pick" | "cancel" {
  const waitMs = input.waitMs ?? HEADER_TAP_WAIT_MS;
  const spanPx = input.spanPx ?? HEADER_TAP_SPAN_PX;
  if (input.second && secondTapWithin(input.first, input.second, waitMs, spanPx)) return "cancel";
  if (input.now - input.first.at >= waitMs) return "pick";
  return "wait";
}

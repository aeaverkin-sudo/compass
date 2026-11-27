import assert from "node:assert/strict";
import test from "node:test";

import { HEADER_TAP_SPAN_PX, HEADER_TAP_WAIT_MS, emptyPhotoDecision, type HeaderTap } from "./header-tap.ts";

const first: HeaderTap = { at: 1_000, x: 40, y: 80 };

test("an empty photo waits, then opens, and a second tap cancels it", () => {
  assert.equal(emptyPhotoDecision({ first, second: null, now: first.at }), "wait");
  assert.equal(emptyPhotoDecision({ first, second: null, now: first.at + HEADER_TAP_WAIT_MS - 1 }), "wait");
  assert.equal(emptyPhotoDecision({ first, second: null, now: first.at + HEADER_TAP_WAIT_MS }), "pick");
  const close: HeaderTap = { at: first.at + HEADER_TAP_WAIT_MS, x: first.x + HEADER_TAP_SPAN_PX, y: first.y };
  assert.equal(emptyPhotoDecision({ first, second: close, now: close.at }), "cancel");
  const late: HeaderTap = { at: first.at + HEADER_TAP_WAIT_MS + 1, x: first.x, y: first.y };
  assert.equal(emptyPhotoDecision({ first, second: late, now: late.at }), "pick");
  const far: HeaderTap = { at: first.at + 10, x: first.x + HEADER_TAP_SPAN_PX + 1, y: first.y };
  assert.equal(emptyPhotoDecision({ first, second: far, now: far.at }), "wait");
});

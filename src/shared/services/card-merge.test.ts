import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";
import { pathToFileURL } from "node:url";
import type { Card } from "@/shared/types";

register(new URL("../../features/contact-collect/voice-reading.alias-hook.mjs", import.meta.url), pathToFileURL("./"));

const { mergeCardScalars } = await import("./card-sync.ts");
const { forgottenCardIds, pruneDeletedCards, DELETED_CARD_HOLD_MS } = await import("./deleted-cards.ts");
const { fullIndexFor, shownIndexFor } = await import("./empty-portfolio.ts");

const KEPT = "11111111-1111-4111-8111-111111111111";
const GONE = "22222222-2222-4222-8222-222222222222";

function card(id: string, name: string): Card {
  return {
    id,
    displayName: name,
    title: "",
    status: "draft",
    publicToken: "a".repeat(21),
    qrVersion: 1,
    contactItemIds: [],
    nextScanAddons: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

test("a local card with no server row stays when it was not deleted", () => {
  const local = [card(KEPT, "Ada")];
  const merged = mergeCardScalars(local, [], new Set());
  assert.deepEqual(merged.map((entry) => entry.id), [KEPT]);
  assert.equal(merged[0]?.displayName, "Ada");
});

test("a local card with no server row is dropped only when its id was deleted", () => {
  const local = [card(KEPT, "Ada"), card(GONE, "Old")];
  const merged = mergeCardScalars(local, [], new Set([GONE]));
  assert.deepEqual(merged.map((entry) => entry.id), [KEPT]);
});

test("a deleted id is forgotten after the server confirms it, or after 30 days", () => {
  const now = Date.parse("2026-06-01T00:00:00.000Z");
  const young = new Date(now - 1000).toISOString();
  const old = new Date(now - DELETED_CARD_HOLD_MS - 1000).toISOString();
  const list = [
    { id: GONE, deletedAt: young },
    { id: KEPT, deletedAt: young },
    { id: "33333333-3333-4333-8333-333333333333", deletedAt: old },
  ];
  assert.deepEqual(
    pruneDeletedCards(list, now, new Set([KEPT])).map((row) => row.id),
    [KEPT],
  );
  assert.equal(forgottenCardIds(list, now).has(GONE), true);
  assert.equal(forgottenCardIds(list, now).has("33333333-3333-4333-8333-333333333333"), false);
});

test("an empty shell is not a deck slide", () => {
  const shell = card(GONE, "");
  const real = card(KEPT, "Ada");
  const cards = [shell, real];
  const shown = cards.filter((entry) => entry.displayName.trim());
  assert.equal(shownIndexFor(cards, shown, 0), 0);
  assert.equal(shown[0]?.id, KEPT);
  assert.equal(fullIndexFor(cards, shown, shown.length), cards.length);
});

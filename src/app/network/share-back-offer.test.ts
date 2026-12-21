import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";
import { pathToFileURL } from "node:url";

register(new URL("../../features/contact-collect/voice-reading.alias-hook.mjs", import.meta.url), pathToFileURL("./"));

const { shareBackContactId, shareBackVisible } = await import("./share-back-offer.ts");

const ID = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const card = { displayName: "Ada", status: "published", isPublic: true };
const phone = [{ value: "+447700900123", type: "phone" }];

test("only a contact id is accepted for the one-time handoff", () => {
  assert.equal(shareBackContactId(ID), ID);
  assert.equal(shareBackContactId("Vasya Petrov"), null);
  assert.equal(shareBackContactId(""), null);
});

test("SHARE BACK stays on the saved id and waits for the fresh list and portfolios", () => {
  const ready = {
    offerId: ID,
    contactId: ID,
    collected: true,
    pushed: false,
    lines: phone,
    listReady: true,
    cardsReady: true,
    cards: [card],
  };
  assert.equal(shareBackVisible(ready), true);
  assert.equal(shareBackVisible({ ...ready, contactId: OTHER }), false);
  assert.equal(shareBackVisible({ ...ready, listReady: false }), false);
  assert.equal(shareBackVisible({ ...ready, cardsReady: false }), false);
  assert.equal(shareBackVisible({ ...ready, pushed: true }), false);
  assert.equal(shareBackVisible({ ...ready, lines: [{ value: "07700900123", type: "phone" }] }), false);
  assert.equal(shareBackVisible({ ...ready, cards: [{ ...card, isPublic: false }] }), false);
});

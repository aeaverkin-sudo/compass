import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";
import { pathToFileURL } from "node:url";

register(new URL("../../features/contact-collect/voice-reading.alias-hook.mjs", import.meta.url), pathToFileURL("./"));

const { displayRubricOrder } = await import("./card-zones.ts");

const CANONICAL = ["position", "company", "contact", "web", "social", "files", "about"];
const MACHINE = ["position", "company", "web", "social", "files", "about", "contact"];

test("an old machine list shows Contacts third, and a custom stays after the seven", () => {
  assert.deepEqual(displayRubricOrder([...MACHINE, "extra-1"]), [...CANONICAL, "extra-1"]);
});

test("a card that never stored company still gets it after Position, then the questionnaire order", () => {
  assert.deepEqual(
    displayRubricOrder(["position", "web", "social", "files", "about", "contact"]),
    CANONICAL,
  );
});

test("a portfolio the user rearranged keeps that order", () => {
  assert.deepEqual(displayRubricOrder(["position", "contact", "web", "company"]), [
    "position",
    "contact",
    "web",
    "company",
  ]);
  assert.deepEqual(displayRubricOrder(["contact", "web"]), ["company", "contact", "web"]);
  assert.deepEqual(
    displayRubricOrder(["position", "company", "extra-1", "web", "social", "files", "about", "contact"]),
    ["position", "company", "extra-1", "web", "social", "files", "about", "contact"],
  );
});

test("the questionnaire order is left as stored", () => {
  assert.deepEqual(displayRubricOrder([...CANONICAL, "extra-2"]), [...CANONICAL, "extra-2"]);
  assert.equal(displayRubricOrder(undefined), undefined);
});

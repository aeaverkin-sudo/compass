import assert from "node:assert/strict";
import test from "node:test";
import {
  addSlideFromAccount,
  dropAddSlideOrigin,
  handAddSlideToAccount,
  rememberAddSlideFromAccount,
  takeAccountReturnScroll,
} from "../../../главный-экран/components/add-slide-origin.ts";

test("the add form remembers Account only until it closes", () => {
  rememberAddSlideFromAccount(240);
  assert.equal(addSlideFromAccount(), true);
  assert.equal(handAddSlideToAccount(), true);
  assert.equal(addSlideFromAccount(), false);
  dropAddSlideOrigin();
  assert.equal(takeAccountReturnScroll(), 240);
  assert.equal(takeAccountReturnScroll(), null);

  rememberAddSlideFromAccount(80);
  dropAddSlideOrigin();
  assert.equal(addSlideFromAccount(), false);
  assert.equal(handAddSlideToAccount(), false);
  assert.equal(takeAccountReturnScroll(), null);

  assert.equal(handAddSlideToAccount(), false);
  assert.equal(takeAccountReturnScroll(), null);
});

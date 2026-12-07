import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";
import { pathToFileURL } from "node:url";

register(new URL("../../features/contact-collect/voice-reading.alias-hook.mjs", import.meta.url), pathToFileURL("./"));

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
    clear: () => values.clear(),
    key: (index: number) => [...values.keys()][index] ?? null,
    get length() {
      return values.size;
    },
  };
}

const local = storage();
const session = storage();
Object.assign(globalThis, { localStorage: local, sessionStorage: session });

const bootstrap = await import("./session-bootstrap.ts");
const { homeEntryHref } = await import("./home-entry.ts");
const { isAccountUser, markRegisteredDevice } = await import("./registered-device.ts");

function reset() {
  local.clear();
  session.clear();
  bootstrap.noteRegisteredSession(false);
  bootstrap.clearRegistrationRequired();
}

test("a registered session is inside, with or without a portfolio", () => {
  reset();
  bootstrap.noteRegisteredSession(true);
  assert.equal(bootstrap.accountAccess(), true);
});

test("an anonymous session or none on a new phone is outside", () => {
  reset();
  assert.equal(bootstrap.accountAccess(), false);
});

test("a registered phone that could not reach the server stays inside", () => {
  reset();
  markRegisteredDevice();
  assert.equal(bootstrap.accountAccess(), true);
});

test("Sign out and a lost login are outside, even on a registered phone", () => {
  reset();
  markRegisteredDevice();
  bootstrap.noteRegisteredSession(true);
  bootstrap.markRegistrationRequired();
  assert.equal(bootstrap.accountAccess(), false);
});

test("a sign-in in the same tab tells the screens at once", () => {
  reset();
  let told = 0;
  const stop = bootstrap.subscribeSessionBootstrap(() => {
    told += 1;
  });
  bootstrap.noteRegisteredSession(true);
  bootstrap.noteRegisteredSession(true);
  stop();
  assert.equal(told, 1);
  assert.equal(bootstrap.accountAccess(), true);
});

test("Sign out in this tab is remembered for the way back", () => {
  reset();
  assert.equal(bootstrap.signedOutHere(), false);
  session.setItem("aded-signed-out", "1");
  assert.equal(bootstrap.signedOutHere(), true);
  bootstrap.clearRegistrationRequired();
  assert.equal(bootstrap.signedOutHere(), false, "the next sign-in in this tab clears it");
});

test("the icon waits only for the session check, never for the cards", () => {
  assert.equal(homeEntryHref({ hydrated: false, sessionReady: true, inside: true }), null);
  assert.equal(homeEntryHref({ hydrated: true, sessionReady: false, inside: true }), null);
  assert.equal(homeEntryHref({ hydrated: true, sessionReady: true, inside: true }), "/main");
  assert.equal(homeEntryHref({ hydrated: true, sessionReady: true, inside: false }), "/create");
});

test("Account counts a signed-in user as registered, not an anonymous one or an unkept event pass", () => {
  assert.equal(isAccountUser({ is_anonymous: false, app_metadata: {} }), true);
  assert.equal(isAccountUser({ is_anonymous: false, app_metadata: { event_trial: false } }), true);
  assert.equal(isAccountUser({ is_anonymous: true, app_metadata: {} }), false);
  assert.equal(isAccountUser({ is_anonymous: false, app_metadata: { event_trial: true } }), false);
});

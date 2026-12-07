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
Object.assign(globalThis, { localStorage: local, sessionStorage: storage() });

const bootstrap = await import("./session-bootstrap.ts");
const { homeEntryHref } = await import("./home-entry.ts");
const { clearRegisteredDevice, isAccountUser, markRegisteredDevice } = await import("./registered-device.ts");

const EXPIRED = "/register?signin=1&expired=1";

function reset() {
  local.clear();
  bootstrap.noteRegisteredSession(false);
  bootstrap.clearRegistrationRequired();
}

function iconLaunch() {
  return homeEntryHref({ hydrated: true, checked: bootstrap.sessionChecked(), inside: bootstrap.accountAccess() });
}

// The check result lives for the page load, so these three run first and in this order.
test("before the session check answers, the device mark alone lets no one in", () => {
  reset();
  markRegisteredDevice();
  assert.equal(bootstrap.sessionChecked(), false);
  assert.equal(bootstrap.accountAccess(), false);
  assert.equal(iconLaunch(), null, "the icon waits");
});

test("a registered phone whose check could not reach the server stays inside", () => {
  reset();
  markRegisteredDevice();
  bootstrap.settleSessionCheck("unreachable");
  assert.equal(bootstrap.accountAccess(), true);
  assert.equal(iconLaunch(), "/main");
  clearRegisteredDevice();
  assert.equal(bootstrap.accountAccess(), false, "a phone that never registered is not let in offline");
});

test("once the server answered without a registered session, the device mark is not enough", () => {
  reset();
  markRegisteredDevice();
  bootstrap.settleSessionCheck("done");
  assert.equal(bootstrap.accountAccess(), false);
  assert.equal(iconLaunch(), "/create", "the landing");
});

test("a registered session is inside, with or without a portfolio", () => {
  reset();
  bootstrap.noteRegisteredSession(true);
  assert.equal(bootstrap.accountAccess(), true);
  assert.equal(iconLaunch(), "/main");
});

test("an anonymous session or none is outside and gets the landing", () => {
  reset();
  assert.equal(bootstrap.accountAccess(), false);
  assert.equal(iconLaunch(), "/create");
  assert.equal(bootstrap.outsidePath(), "/");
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

test("Sign out leaves to the landing, now and when a working address is opened again", () => {
  reset();
  markRegisteredDevice();
  bootstrap.noteRegisteredSession(true);
  bootstrap.noteSignedOutByHand();
  assert.equal(bootstrap.registeredSession(), false);
  assert.equal(bootstrap.accountAccess(), false);
  assert.equal(iconLaunch(), "/create");
  assert.equal(bootstrap.outsidePath(), "/", "the gate");
  // The next page load finds no session on a registered phone and marks the login lost.
  assert.equal(local.getItem("aded-signed-out"), "1", "the mark outlives the page");
  bootstrap.markRegistrationRequired();
  assert.equal(bootstrap.outsidePath({ expired: true }), "/", "not Session expired");
});

test("Delete account drops the session in memory, so the icon opens the landing, not Main", () => {
  reset();
  markRegisteredDevice();
  bootstrap.noteRegisteredSession(true);
  clearRegisteredDevice();
  bootstrap.noteSignedOutByHand();
  assert.equal(bootstrap.registeredSession(), false);
  assert.equal(iconLaunch(), "/create");
  assert.equal(bootstrap.outsidePath({ expired: true }), "/");
});

test("a lost login, with no Sign out tapped, still says Session expired", () => {
  reset();
  markRegisteredDevice();
  bootstrap.markRegistrationRequired();
  assert.equal(bootstrap.accountAccess(), false);
  assert.equal(bootstrap.outsidePath({ expired: true }), EXPIRED);
});

test("the next sign-in clears the Sign out mark", () => {
  reset();
  bootstrap.noteSignedOutByHand();
  assert.equal(bootstrap.signedOutByHand(), true);
  bootstrap.clearRegistrationRequired();
  assert.equal(bootstrap.signedOutByHand(), false);
  bootstrap.markRegistrationRequired();
  assert.equal(bootstrap.outsidePath({ expired: true }), EXPIRED, "a later lost login is Session expired again");
});

test("Account counts a signed-in user as registered, not an anonymous one or an unkept event pass", () => {
  assert.equal(isAccountUser({ is_anonymous: false, app_metadata: {} }), true);
  assert.equal(isAccountUser({ is_anonymous: false, app_metadata: { event_trial: false } }), true);
  assert.equal(isAccountUser({ is_anonymous: true, app_metadata: {} }), false);
  assert.equal(isAccountUser({ is_anonymous: false, app_metadata: { event_trial: true } }), false);
});

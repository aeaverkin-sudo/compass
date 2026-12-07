import assert from "node:assert/strict";
import { register } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

register(new URL("./purge-fakes/hook.mjs", import.meta.url), pathToFileURL("./"));

const { runPurge } = await import("./trial-purge.ts");
const api = fileURLToPath(new URL("../../app/api/", import.meta.url));
const deleteRoute = await import(pathToFileURL(join(api, "account/delete/route.ts")).href);

type Fake = {
  profiles: { id: string; registered_at: null; draft_expires_at: null; created_at: string }[];
  counts: Record<string, number>;
  owner: string | null;
  queries: string[];
  lists: [string, string][];
  calls: unknown[][];
};

const OWNER = "550e8400-e29b-41d4-a716-446655440000";
const ANON = "6ba7b810-9dad-41d1-80b4-00c04fd430c8";
const THREE_DAYS_AGO = new Date(Date.now() - 72 * 60 * 60 * 1000).toISOString();

function reset(): Fake {
  const state: Fake = { profiles: [], counts: {}, owner: null, queries: [], lists: [], calls: [] };
  (globalThis as unknown as { purgeFake: Fake }).purgeFake = state;
  return state;
}

function calledWith(state: Fake, name: string) {
  return state.calls.filter(([called]) => called === name).map(([, ...args]) => args);
}

test("the purge deletes no account, even one it used to take", async () => {
  const state = reset();
  state.profiles = [{ id: ANON, registered_at: null, draft_expires_at: null, created_at: THREE_DAYS_AGO }];
  const report = await runPurge();
  assert.deepEqual(calledWith(state, "deleteOwnAccount"), []);
  assert.equal(state.queries.includes("profiles"), false);
  assert.deepEqual(calledWith(state, "deleteAttachment"), []);
  assert.deepEqual(calledWith(state, "removeStoredObject"), []);
  assert.equal(report.purgedAnon, 0);
});

test("the rest of the purge still runs and reports", async () => {
  const state = reset();
  state.counts = { pending_email_signups: 2, guestReceipts: 1, productCounts: 3 };
  const report = await runPurge();
  assert.deepEqual(report, {
    purgedTrials: 0,
    purgedAnon: 0,
    expiredCodes: 2,
    staleTransfers: 1,
    orphanFiles: 0,
    scrubbedGuests: 0,
    purgedProductCounts: 3,
  });
  for (const table of ["pending_email_signups", "card_transfers", "attachments", "events"]) {
    assert.ok(state.queries.includes(table), table);
  }
  assert.deepEqual(
    state.lists.map(([bucket]) => bucket),
    ["card-attachments", "transfer-assets", "contact-files"],
  );
  for (const name of ["transferIdsHeldByCopying", "purgeExpiredGuestReceipts", "purgeProductCounts"]) {
    assert.equal(calledWith(state, name).length, 1, name);
  }
});

function post(body: unknown) {
  return new Request("http://test.local/api/account/delete", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("Delete account still deletes the signed-in account once it is confirmed", async () => {
  const state = reset();
  state.owner = OWNER;
  const refused = await deleteRoute.POST(post({ confirm: "delete" }));
  assert.equal(refused.status, 400);
  assert.deepEqual(calledWith(state, "deleteOwnAccount"), []);

  const done = await deleteRoute.POST(post({ confirm: "DELETE" }));
  assert.equal(done.status, 200);
  assert.deepEqual(await done.json(), { ok: true });
  assert.deepEqual(calledWith(state, "deleteOwnAccount"), [[OWNER]]);
});

test("Delete account without a session deletes nothing", async () => {
  const state = reset();
  const response = await deleteRoute.POST(post({ confirm: "DELETE" }));
  assert.equal(response.status, 401);
  assert.deepEqual(calledWith(state, "deleteOwnAccount"), []);
});

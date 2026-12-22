import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";

register(new URL("./store-file-link.hook.mjs", import.meta.url));

const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER = "99999999-9999-4999-8999-999999999999";
const CONTACT = "22222222-2222-4222-8222-222222222222";
const FILE = "33333333-3333-4333-8333-333333333333";
const FILTER = JSON.stringify([{ id: FILE }]);

type Answer = { data: unknown; error: { message: string } | null };

const row = {
  id: CONTACT,
  display_name: "Radio Test",
  photo_attachment_id: null,
  position: "",
  company: "",
  note: "",
  event_tag: "",
  source: "manual",
  lines: [],
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
  pushback_at: null,
  pushback_channel: null,
  pushback_card_id: null,
  header_field: null,
  web: [],
  social: [],
  about: "",
  files: [{ id: FILE, name: "note.pdf", type: "pdf" }],
};

function query() {
  const state: { op: string; contains: string | null; owner: string | null } = {
    op: "select",
    contains: null,
    owner: null,
  };
  const api = {
    select() {
      return api;
    },
    eq(column: string, value: string) {
      if (column === "owner_id") state.owner = value;
      return api;
    },
    contains(_column: string, value: string) {
      state.contains = value;
      return api;
    },
    limit() {
      return api;
    },
    order() {
      return api;
    },
    delete() {
      state.op = "delete";
      return api;
    },
    maybeSingle() {
      return Promise.resolve({ data: row, error: null });
    },
    then(resolve: (value: Answer) => void, reject: (error: unknown) => void) {
      try {
        resolve(globalThis.__fileAnswer(state));
      } catch (error) {
        reject(error);
      }
    },
  };
  return api;
}

const { deleteExternalContact } = await import("./store.ts");

function install(link: Answer, ownerId = OWNER) {
  const removed: { path: string; bucket: string }[] = [];
  const deleted: { id: string; ownerId: string }[] = [];
  const seen: string[] = [];
  globalThis.__fileRemoved = removed;
  globalThis.__fileDeleted = deleted;
  globalThis.__fileAdmin = { from: () => query() };
  globalThis.__fileLoad = (id: string) => {
    if (id !== FILE) return null;
    return {
      id,
      owner_id: ownerId,
      bucket: "contact-files",
      storage_path: `${OWNER}/${CONTACT}/${FILE}`,
      status: "ready",
      mime: "application/pdf",
    };
  };
  globalThis.__fileAnswer = (state: { op: string; contains: string | null; owner: string | null }) => {
    if (state.op === "delete") {
      assert.equal(state.owner, OWNER);
      return { data: null, error: null };
    }
    assert.equal(state.contains, FILTER);
    seen.push(state.contains);
    return link;
  };
  return { removed, deleted, seen };
}

test("a linked file stays in storage", async () => {
  const storage = install({ data: [{ id: CONTACT }], error: null });
  const result = await deleteExternalContact(OWNER, CONTACT);
  assert.equal(result.ok, true);
  assert.deepEqual(storage.seen, [FILTER]);
  assert.deepEqual(storage.removed, []);
  assert.deepEqual(storage.deleted, []);
});

test("an unlinked file can be removed", async () => {
  const storage = install({ data: [], error: null });
  const result = await deleteExternalContact(OWNER, CONTACT);
  assert.equal(result.ok, true);
  assert.deepEqual(storage.removed, [{ path: `${OWNER}/${CONTACT}/${FILE}`, bucket: "contact-files" }]);
  assert.deepEqual(storage.deleted, [{ id: FILE, ownerId: OWNER }]);
});

test("a failed link check leaves the file in storage", async () => {
  const storage = install({ data: null, error: { message: "invalid input syntax for type json" } });
  const result = await deleteExternalContact(OWNER, CONTACT);
  assert.equal(result.ok, true);
  assert.deepEqual(storage.removed, []);
  assert.deepEqual(storage.deleted, []);
});

test("another owner's unlinked file is not removed", async () => {
  const storage = install({ data: [], error: null }, OTHER);
  const result = await deleteExternalContact(OWNER, CONTACT);
  assert.equal(result.ok, true);
  assert.deepEqual(storage.removed, []);
  assert.deepEqual(storage.deleted, []);
});

declare global {
  var __fileAdmin: { from: () => unknown };
  var __fileLoad: (id: string) => unknown;
  var __fileRemoved: { path: string; bucket: string }[];
  var __fileDeleted: { id: string; ownerId: string }[];
  var __fileAnswer: (state: { op: string; contains: string | null; owner: string | null }) => Answer;
}

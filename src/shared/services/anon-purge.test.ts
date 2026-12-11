import assert from "node:assert/strict";
import test from "node:test";
import {
  ANON_ABANDONED_AFTER_MS,
  ANON_FILE_BUCKETS,
  ANON_HOLD_PROBES,
  anonymousDirectory,
  previewAbandonedAnonymous,
  profileIsServiceOnly,
  purgeAbandonedAnonymous,
  type AnonAuthUser,
  type AnonDirectory,
  type AnonProbe,
} from "./anon-purge.ts";

const NOW = Date.parse("2026-12-11T12:00:00.000Z");
const OLD = new Date(NOW - ANON_ABANDONED_AFTER_MS - 60_000).toISOString();
const YOUNG = new Date(NOW - ANON_ABANDONED_AFTER_MS + 60_000).toISOString();
const EXACT = new Date(NOW - ANON_ABANDONED_AFTER_MS).toISOString();

const EMPTY_PROFILE = {
  id: "anon",
  created_at: OLD,
  plan: "free",
  event_trial: false,
  accept_share_back: true,
  welcome_token_active: true,
  registered_at: null,
  draft_expires_at: null,
  purge_at: null,
};

function user(patch: Partial<AnonAuthUser> = {}): AnonAuthUser {
  return {
    id: "anon",
    is_anonymous: true,
    created_at: OLD,
    email: null,
    phone: null,
    identities: [{ provider: "anonymous" }],
    ...patch,
  };
}

function directory(users: AnonAuthUser[], patch: Partial<AnonDirectory> = {}): AnonDirectory & { claimed: string[] } {
  const claimed: string[] = [];
  const empty: AnonProbe = { count: 0, error: null };
  return {
    claimed,
    async listUsers() {
      return { users, error: null };
    },
    async getUser(id) {
      return { user: users.find((item) => item.id === id) ?? null, error: null };
    },
    async profile() {
      return { row: { ...EMPTY_PROFILE }, error: null };
    },
    async count() {
      return empty;
    },
    async files() {
      return empty;
    },
    async claim(id) {
      claimed.push(id);
      return { status: "deleted", error: null };
    },
    ...patch,
    claimed,
  };
}

test("an empty anonymous account older than 48 hours is a candidate, and the preview deletes nothing", async () => {
  const dir = directory([user()]);
  const report = await previewAbandonedAnonymous(dir, NOW);
  assert.deepEqual(report.candidates, [{ id: "anon" }]);
  assert.deepEqual(report.skipped, []);
  assert.equal(report.errors, 0);
  assert.deepEqual(dir.claimed, []);
});

test("an anonymous account younger than 48 hours, or exactly 48 hours, stays", async () => {
  const young = await previewAbandonedAnonymous(directory([user({ created_at: YOUNG })]), NOW);
  const exact = await previewAbandonedAnonymous(directory([user({ created_at: EXACT })]), NOW);
  assert.deepEqual(young.candidates, []);
  assert.equal(young.skipped[0]?.reason, "too-new");
  assert.deepEqual(exact.candidates, []);
  assert.equal(exact.skipped[0]?.reason, "too-new");
});

test("a real account stays even with no registered_at and no cards", async () => {
  const dir = directory([
    user({ id: "real", is_anonymous: false, email: "person@example.com", identities: [{ provider: "email" }] }),
  ]);
  dir.profile = async () => ({ row: { id: "real", registered_at: null }, error: null });
  const report = await previewAbandonedAnonymous(dir, NOW);
  assert.deepEqual(report.candidates, []);
  assert.equal(report.registered, 1);
  assert.deepEqual(report.skipped, []);
});

test("an anonymous account with a portfolio, a used profile, or an email stays", async () => {
  const withCard = directory([user()]);
  withCard.count = async (table) => ({ count: table === "cards" ? 1 : 0, error: null });
  const card = await previewAbandonedAnonymous(withCard, NOW);
  assert.equal(card.skipped[0]?.reason, "has-data");
  assert.equal(card.skipped[0]?.detail, "cards");

  const used = directory([user()]);
  used.profile = async () => ({ row: { ...EMPTY_PROFILE, registered_at: OLD, event_trial: true }, error: null });
  const profile = await previewAbandonedAnonymous(used, NOW);
  assert.equal(profile.skipped[0]?.detail, "profile");

  const named = await previewAbandonedAnonymous(directory([user({ email: "guest@example.com" })]), NOW);
  assert.equal(named.skipped[0]?.detail, "identity");
  assert.equal(JSON.stringify(named).includes("guest@example.com"), false);
});

test("a recent last sign-in does not keep an otherwise empty old anonymous account", async () => {
  const signed = user() as AnonAuthUser & { last_sign_in_at: string };
  signed.last_sign_in_at = new Date(NOW).toISOString();
  const report = await previewAbandonedAnonymous(directory([signed]), NOW);
  assert.deepEqual(report.candidates, [{ id: "anon" }]);
});

test("a failed check deletes nothing and is not a candidate", async () => {
  const dir = directory([user()]);
  dir.count = async () => ({ count: null, error: "relation does not exist" });
  const report = await previewAbandonedAnonymous(dir, NOW);
  assert.deepEqual(report.candidates, []);
  assert.equal(report.skipped[0]?.reason, "unread");
  assert.deepEqual(dir.claimed, []);
});

test("a stale list does not delete an account that registered or gained data after it was chosen", async () => {
  const registered = directory([user()]);
  registered.getUser = async () => ({
    user: user({ is_anonymous: false, identities: [{ provider: "email" }] }),
    error: null,
  });
  const becameReal = await purgeAbandonedAnonymous(registered, ["anon"], NOW);
  assert.equal(becameReal.deleted, 0);
  assert.equal(becameReal.skipped[0]?.reason, "not-anonymous");
  assert.deepEqual(registered.claimed, []);

  const gained = directory([user()]);
  gained.count = async (table) => ({ count: table === "cards" ? 1 : 0, error: null });
  const gainedData = await purgeAbandonedAnonymous(gained, ["anon"], NOW);
  assert.equal(gainedData.deleted, 0);
  assert.equal(gainedData.skipped[0]?.detail, "cards");
  assert.deepEqual(gained.claimed, []);

  const raced = directory([user()]);
  raced.claim = async (id) => {
    raced.claimed.push(id);
    return { status: "has-data", error: null };
  };
  const changed = await purgeAbandonedAnonymous(raced, ["anon"], NOW);
  assert.equal(changed.deleted, 0);
  assert.equal(changed.skipped[0]?.reason, "has-data");
  assert.deepEqual(raced.claimed, ["anon"]);
});

test("a missing user or a failed recheck is skipped", async () => {
  const gone = directory([]);
  const missing = await purgeAbandonedAnonymous(gone, ["anon"], NOW);
  assert.equal(missing.deleted, 0);
  assert.equal(missing.skipped[0]?.reason, "missing");

  const broken = directory([user()]);
  broken.getUser = async () => ({ user: null, error: "timeout" });
  const failed = await purgeAbandonedAnonymous(broken, ["anon"], NOW);
  assert.equal(failed.deleted, 0);
  assert.equal(failed.skipped[0]?.reason, "unread");
  assert.deepEqual(broken.claimed, []);
});

test("the service profile defaults are not user data", () => {
  assert.equal(profileIsServiceOnly({ ...EMPTY_PROFILE }), true);
  assert.equal(profileIsServiceOnly(null), true);
  assert.equal(profileIsServiceOnly({ plan: "paid" }), false);
  assert.equal(profileIsServiceOnly({ welcome_token_hash: "hash" }), false);
});

test("every hold probe is named", () => {
  assert.ok(ANON_HOLD_PROBES.some(([table]) => table === "wallet_pass_devices"));
  assert.ok(ANON_HOLD_PROBES.some(([table, column]) => table === "event_registrations" && column === "user_id"));
  assert.ok(ANON_HOLD_PROBES.some(([table]) => table === "attachments"));
  assert.ok(ANON_HOLD_PROBES.some(([table]) => table === "events"));
  assert.deepEqual(ANON_FILE_BUCKETS, ["card-attachments", "contact-files"]);
});

test("a count uses the probe column, not a fixed id", async () => {
  let selected = "";
  const query = Promise.resolve({ count: 0, error: null, status: 200 });
  const admin = {
    auth: {
      admin: {
        listUsers: async () => ({ data: { users: [] }, error: null }),
        getUserById: async () => ({ data: { user: null }, error: null }),
      },
    },
    from() {
      return {
        select(columns: string) {
          selected = columns;
          return { eq: () => Object.assign(query, { maybeSingle: async () => ({ data: null, error: null }) }) };
        },
      };
    },
    storage: { from: () => ({ list: async () => ({ data: [], error: null }) }) },
    rpc: async () => ({ data: null, error: null }),
  };
  const probe = await anonymousDirectory(admin).count("pending_email_signups", "user_id", "anon");
  assert.equal(selected, "user_id");
  assert.equal(probe.count, 0);
  assert.equal(probe.error, null);
});

test("a file check reads every user-prefixed bucket", async () => {
  const seen: string[] = [];
  const admin = {
    auth: {
      admin: {
        listUsers: async () => ({ data: { users: [] }, error: null }),
        getUserById: async () => ({ data: { user: null }, error: null }),
      },
    },
    from() {
      return { select: () => ({ eq: () => Promise.resolve({ count: 0, error: null }) }) };
    },
    storage: {
      from(bucket: string) {
        seen.push(bucket);
        return {
          list: async () => {
            if (bucket === "card-attachments") return { data: [], error: null };
            if (bucket === "contact-files") return { data: [{ name: "file" }], error: null };
            return { data: [], error: null };
          },
        };
      },
    },
    rpc: async () => ({ data: null, error: null }),
  };
  const hit = await anonymousDirectory(admin).files("anon");
  assert.deepEqual(seen, ["card-attachments", "contact-files"]);
  assert.equal(hit.count, 1);
  assert.equal(hit.error, null);

  const absent = {
    ...admin,
    storage: {
      from(bucket: string) {
        return {
          list: async () =>
            bucket === "contact-files"
              ? { data: null, error: { message: "Bucket not found" } }
              : { data: [], error: null },
        };
      },
    },
  };
  const empty = await anonymousDirectory(absent).files("anon");
  assert.equal(empty.count, 0);
  assert.equal(empty.error, null);

  const broken = {
    ...admin,
    storage: {
      from() {
        return { list: async () => ({ data: null, error: { message: "permission denied" } }) };
      },
    },
  };
  const missed = await anonymousDirectory(broken).files("anon");
  assert.equal(missed.count, null);
  assert.equal(missed.error, "permission denied");
});

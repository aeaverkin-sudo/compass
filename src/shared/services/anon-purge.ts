/**
 * Empty anonymous accounts left by the old guest sign-in.
 * A profile row alone is not user data: the auth trigger inserts one for every user.
 * last_sign_in_at is not use. Closing a tab is not a sign-out. This file does not guess either.
 * compass-purge calls this. The delete itself is purge_empty_anonymous: it locks the auth
 * row, checks again, and deletes in that same call. There is no deleteUser fallback.
 */

export const ANON_ABANDONED_AFTER_MS = 48 * 60 * 60 * 1000;

/** Rows that mean the person kept something. A missing table is an incomplete check, not an empty one. */
export const ANON_HOLD_PROBES = [
  ["cards", "owner_id"],
  ["items", "owner_id"],
  ["attachments", "owner_id"],
  ["external_contacts", "owner_id"],
  ["connections", "owner_id"],
  ["connections", "saved_owner_id"],
  ["note_receipts", "user_id"],
  ["consents", "user_id"],
  ["pending_email_signups", "user_id"],
  ["email_history", "user_id"],
  ["events", "owner_id"],
  ["event_registrations", "user_id"],
  ["event_registrations", "checked_in_by"],
  ["event_team", "user_id"],
  ["event_manager_invites", "created_by"],
  ["event_manager_invites", "used_by"],
  ["event_guest_lists", "created_by"],
  ["event_guests", "user_id"],
  ["wallet_pass_devices", "owner_id"],
  ["card_tombstones", "owner_id"],
  ["card_stats_resets", "owner_id"],
  ["product_daily_counts", "owner_id"],
  ["product_count_objections", "owner_id"],
] as const;

/**
 * Objects named {userId}/... . transfer-assets and event-posters are not.
 * Those two are held by attachments.owner_id and events.owner_id above.
 */
export const ANON_FILE_BUCKETS = ["card-attachments", "contact-files"] as const;

const SERVICE_DEFAULTS: Record<string, unknown> = {
  plan: "free",
  event_trial: false,
  accept_share_back: true,
  welcome_token_active: true,
};

const PROFILE_IGNORED = new Set(["id", "created_at"]);

export type AnonAuthUser = {
  id: string;
  is_anonymous?: boolean | null;
  created_at?: string | null;
  email?: string | null;
  phone?: string | null;
  identities?: { provider?: string }[] | null;
};

export type AnonSkipReason = "not-anonymous" | "too-new" | "missing" | "has-data" | "unread";

export type AnonSkip = { id: string; reason: AnonSkipReason; detail?: string };

export type AnonPreview = {
  candidates: { id: string }[];
  skipped: AnonSkip[];
  registered: number;
  errors: number;
};

export type AnonPurgeResult = {
  deleted: number;
  skipped: AnonSkip[];
  errors: number;
};

export type AnonProbe = { count: number | null; error: string | null };

/**
 * `claim` is the locked delete. The preview never calls it.
 * A status other than `deleted` means the row was still there and was left in place.
 */
export type AnonDirectory = {
  listUsers(page: number): Promise<{ users: AnonAuthUser[]; error: string | null }>;
  getUser(id: string): Promise<{ user: AnonAuthUser | null; error: string | null }>;
  profile(id: string): Promise<{ row: Record<string, unknown> | null; error: string | null }>;
  count(table: string, column: string, id: string): Promise<AnonProbe>;
  files(id: string): Promise<AnonProbe>;
  claim(id: string): Promise<{ status: string | null; error: string | null }>;
};

/** The trigger row, including later columns still on their default. Any other value is kept. */
export function profileIsServiceOnly(row: Record<string, unknown> | null): boolean {
  if (!row) return true;
  for (const [key, value] of Object.entries(row)) {
    if (PROFILE_IGNORED.has(key) || value == null) continue;
    if (key in SERVICE_DEFAULTS && value === SERVICE_DEFAULTS[key]) continue;
    return false;
  }
  return true;
}

export function abandonedLongEnough(createdAt: string | null | undefined, now: number): "ok" | "too-new" | "unread" {
  if (!createdAt) return "unread";
  const created = Date.parse(createdAt);
  if (!Number.isFinite(created)) return "unread";
  return now - created > ANON_ABANDONED_AFTER_MS ? "ok" : "too-new";
}

function hasIdentity(user: AnonAuthUser): boolean {
  if (user.email?.trim() || user.phone?.trim()) return true;
  return (user.identities ?? []).some((item) => item.provider && item.provider !== "anonymous");
}

async function heldBy(directory: AnonDirectory, id: string): Promise<{ detail: string } | { error: string }> {
  const profile = await directory.profile(id);
  if (profile.error) return { error: profile.error };
  if (!profileIsServiceOnly(profile.row)) return { detail: "profile" };
  for (const [table, column] of ANON_HOLD_PROBES) {
    const probe = await directory.count(table, column, id);
    if (probe.error || probe.count == null) return { error: probe.error ?? "unread" };
    if (probe.count > 0) return { detail: table };
  }
  const files = await directory.files(id);
  if (files.error || files.count == null) return { error: files.error ?? "unread" };
  if (files.count > 0) return { detail: "files" };
  return { detail: "" };
}

/** One user, already loaded. Does not delete. A real account is not a skip row: the caller only counts it. */
export async function classifyAnonymous(
  directory: AnonDirectory,
  user: AnonAuthUser,
  now: number,
): Promise<{ kind: "candidate" } | { kind: "skip"; reason: AnonSkipReason; detail?: string } | { kind: "registered" }> {
  if (user.is_anonymous == null) return { kind: "skip", reason: "unread", detail: "is_anonymous" };
  if (user.is_anonymous !== true) return { kind: "registered" };
  const age = abandonedLongEnough(user.created_at, now);
  if (age === "too-new") return { kind: "skip", reason: "too-new" };
  if (age === "unread") return { kind: "skip", reason: "unread", detail: "created_at" };
  if (hasIdentity(user)) return { kind: "skip", reason: "has-data", detail: "identity" };
  const held = await heldBy(directory, user.id);
  if ("error" in held) return { kind: "skip", reason: "unread", detail: held.error };
  if (held.detail) return { kind: "skip", reason: "has-data", detail: held.detail };
  return { kind: "candidate" };
}

/** Lists anonymous accounts and why each one stays. Never deletes. */
export async function previewAbandonedAnonymous(directory: AnonDirectory, now = Date.now()): Promise<AnonPreview> {
  const report: AnonPreview = { candidates: [], skipped: [], registered: 0, errors: 0 };
  for (let page = 1; page < 1000; page += 1) {
    const listed = await directory.listUsers(page);
    if (listed.error) {
      report.errors += 1;
      report.skipped.push({ id: "", reason: "unread", detail: "list" });
      return report;
    }
    for (const user of listed.users) {
      if (!user.id) {
        report.errors += 1;
        continue;
      }
      try {
        const verdict = await classifyAnonymous(directory, user, now);
        if (verdict.kind === "registered") report.registered += 1;
        else if (verdict.kind === "candidate") report.candidates.push({ id: user.id });
        else report.skipped.push({ id: user.id, reason: verdict.reason, detail: verdict.detail });
      } catch {
        report.errors += 1;
        report.skipped.push({ id: user.id, reason: "unread" });
      }
    }
    if (listed.users.length < 200) return report;
  }
  report.errors += 1;
  report.skipped.push({ id: "", reason: "unread", detail: "list" });
  return report;
}

const CLAIM_STATUS = new Set(["deleted", "not-anonymous", "too-new", "missing", "has-data", "unread"]);

/**
 * Asks the locked database function to delete each id.
 * The function, not this recheck, decides. A failed call deletes nothing.
 */
export async function purgeAbandonedAnonymous(
  directory: AnonDirectory,
  ids: string[],
  now = Date.now(),
): Promise<AnonPurgeResult> {
  const report: AnonPurgeResult = { deleted: 0, skipped: [], errors: 0 };
  for (const id of ids) {
    let loaded: { user: AnonAuthUser | null; error: string | null };
    try {
      loaded = await directory.getUser(id);
    } catch {
      report.errors += 1;
      report.skipped.push({ id, reason: "unread" });
      continue;
    }
    if (loaded.error) {
      report.errors += 1;
      report.skipped.push({ id, reason: "unread" });
      continue;
    }
    if (!loaded.user) {
      report.skipped.push({ id, reason: "missing" });
      continue;
    }
    let verdict: Awaited<ReturnType<typeof classifyAnonymous>>;
    try {
      verdict = await classifyAnonymous(directory, loaded.user, now);
    } catch {
      report.errors += 1;
      report.skipped.push({ id, reason: "unread" });
      continue;
    }
    if (verdict.kind !== "candidate") {
      if (verdict.kind === "registered") report.skipped.push({ id, reason: "not-anonymous" });
      else report.skipped.push({ id, reason: verdict.reason, detail: verdict.detail });
      continue;
    }
    let claimed: { status: string | null; error: string | null };
    try {
      claimed = await directory.claim(id);
    } catch {
      report.errors += 1;
      report.skipped.push({ id, reason: "unread" });
      continue;
    }
    if (claimed.error || claimed.status !== "deleted") {
      const status = claimed.status && CLAIM_STATUS.has(claimed.status) ? claimed.status : "unread";
      if (claimed.error || status === "unread") report.errors += 1;
      if (status !== "deleted") {
        report.skipped.push({
          id,
          reason: status === "deleted" ? "unread" : (status as AnonSkipReason),
          detail: claimed.error ?? undefined,
        });
      }
      continue;
    }
    report.deleted += 1;
  }
  return report;
}

type QueryError = { message: string } | null;

/**
 * The service client. `from` stays loose: matching the generated query builder
 * makes the type checker recurse forever and then reject the real client.
 */
type AdminList = {
  auth: {
    admin: {
      listUsers(args: { page: number; perPage: number }): Promise<{
        data: { users: AnonAuthUser[] } | null;
        error: QueryError;
      }>;
      getUserById(id: string): Promise<{
        data: { user: AnonAuthUser | null } | null;
        error: QueryError;
      }>;
    };
  };
  from(table: string): any;
  storage: { from(bucket: string): any };
  rpc(fn: string, args: { target: string }): any;
};

function messageOf(error: { message: string } | null): string | null {
  return error?.message ?? null;
}

/** The service client, with the locked delete behind `claim`. */
export function anonymousDirectory(admin: AdminList): AnonDirectory {
  return {
    async listUsers(page) {
      const listed = await admin.auth.admin.listUsers({ page, perPage: 200 });
      const error = messageOf(listed.error);
      if (error) return { users: [], error };
      return { users: listed.data?.users ?? [], error: null };
    },
    async getUser(id) {
      const loaded = await admin.auth.admin.getUserById(id);
      const error = messageOf(loaded.error);
      if (error) return { user: null, error };
      return { user: loaded.data?.user ?? null, error: null };
    },
    async profile(id) {
      const row = await admin.from("profiles").select("*").eq("id", id).maybeSingle();
      const error = messageOf(row.error);
      if (error) return { row: null, error };
      return { row: row.data, error: null };
    },
    async count(table, column, id) {
      // The filtered column, not a fixed `id`. pending_email_signups has no id column.
      const probe = await admin.from(table).select(column, { count: "exact", head: true }).eq(column, id);
      const error = messageOf(probe.error);
      const status = (probe as { status?: number }).status;
      const httpError = typeof status === "number" && status >= 400;
      if ((error && error.trim()) || httpError || probe.count == null) {
        const detail = error?.trim() || (httpError ? `status ${status}` : "unread");
        return { count: null, error: detail };
      }
      return { count: probe.count, error: null };
    },
    async files(id) {
      let count = 0;
      for (const bucket of ANON_FILE_BUCKETS) {
        const listed = await admin.storage.from(bucket).list(id, { limit: 1 });
        const error = messageOf(listed.error);
        if (error) {
          if (/bucket|not found|does not exist/i.test(error)) continue;
          return { count: null, error };
        }
        count += (listed.data ?? []).length;
        if (count > 0) return { count, error: null };
      }
      return { count, error: null };
    },
    async claim(id) {
      const claimed = await admin.rpc("purge_empty_anonymous", { target: id });
      const error = messageOf(claimed.error);
      if (error) return { status: null, error };
      return { status: typeof claimed.data === "string" ? claimed.data : null, error: null };
    },
  };
}

export type AnonRun = { deleted: number; candidates: number; skipped: number; errors: number };

/** Preview, then ask the locked function to delete only the candidates. Counts only, no addresses. */
export async function purgeEmptyAnonymousAccounts(admin: AdminList, now = Date.now()): Promise<AnonRun> {
  const directory = anonymousDirectory(admin);
  const preview = await previewAbandonedAnonymous(directory, now);
  const removed = await purgeAbandonedAnonymous(
    directory,
    preview.candidates.map((item) => item.id),
    now,
  );
  return {
    deleted: removed.deleted,
    candidates: preview.candidates.length,
    skipped: preview.skipped.length + removed.skipped.length,
    errors: preview.errors + removed.errors,
  };
}

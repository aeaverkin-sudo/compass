import { createAdminSupabaseClient } from "@/shared/lib/supabase/admin";
import { sessionUser } from "@/shared/lib/supabase/session-user";
import { CARD_ATTACHMENTS_BUCKET } from "@/shared/services/attachment-limits";
import { readAccountStatus } from "@/shared/services/trial";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type AttachmentStatus = "pending" | "ready";

export type AttachmentRow = {
  id: string;
  owner_id: string;
  bucket: string;
  storage_path: string;
  mime: string;
  byte_size: number;
  original_name: string | null;
  status: AttachmentStatus;
};

export type ApiFail = { ok: false; status: number; error: string };

export function fail(status: number, error: string): ApiFail {
  return { ok: false, status, error };
}

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export function safeOriginalName(name: unknown): string | null {
  if (typeof name !== "string") return null;
  const base = name.split(/[/\\]/).pop()?.replace(/[\u0000-\u001f]/g, "").trim() ?? "";
  if (!base) return null;
  return base.slice(0, 180);
}

export function storagePath(ownerId: string, cardId: string | null, attachmentId: string): string {
  const folder = cardId && isUuid(cardId) ? cardId : "profile";
  return `${ownerId}/${folder}/${attachmentId}`;
}

/** Who is signed in with a real account. Guest sessions are refused. Reading the access token does not rotate the refresh token. */
export async function requireOwnerId(): Promise<{ ok: true; id: string } | ApiFail> {
  const user = await sessionUser();
  if (!user) return fail(401, "Unauthorized");
  if (user.is_anonymous) return fail(401, "Sign in");
  return { ok: true, id: user.id };
}

export async function readyByteTotal(ownerId: string): Promise<number> {
  const admin = createAdminSupabaseClient();
  const { data, error } = await admin
    .from("attachments")
    .select("byte_size")
    .eq("owner_id", ownerId)
    .eq("status", "ready");
  if (error) throw new Error(error.message);
  return (data ?? []).reduce((sum, row) => sum + Number(row.byte_size ?? 0), 0);
}

export function quotaAllows(used: number, incoming: number, limit: number): boolean {
  return used + incoming <= limit;
}

export async function accountBytesLimit(ownerId: string): Promise<number> {
  return (await readAccountStatus(ownerId)).bytesLimit;
}

export async function insertAttachment(row: {
  id: string;
  ownerId: string;
  path: string;
  mime: string;
  byteSize: number;
  originalName: string | null;
  status: AttachmentStatus;
  bucket?: string;
}): Promise<void> {
  const admin = createAdminSupabaseClient();
  const { error } = await admin.from("attachments").insert({
    id: row.id,
    owner_id: row.ownerId,
    bucket: row.bucket ?? CARD_ATTACHMENTS_BUCKET,
    storage_path: row.path,
    mime: row.mime,
    byte_size: row.byteSize,
    original_name: row.originalName,
    status: row.status,
  });
  if (error) throw new Error(error.message);
}

export async function deleteAttachment(id: string, ownerId: string): Promise<void> {
  const admin = createAdminSupabaseClient();
  await admin.from("attachments").delete().eq("id", id).eq("owner_id", ownerId);
}

export async function removeStoredObject(path: string, bucket = CARD_ATTACHMENTS_BUCKET): Promise<void> {
  const admin = createAdminSupabaseClient();
  await admin.storage.from(bucket).remove([path]);
}

export async function loadAttachment(id: string): Promise<AttachmentRow | null> {
  const admin = createAdminSupabaseClient();
  const { data, error } = await admin
    .from("attachments")
    .select("id, owner_id, bucket, storage_path, mime, byte_size, original_name, status")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  return data as AttachmentRow;
}

/** Ready object bytes from either private bucket. */
export async function downloadAttachmentBytes(
  row: AttachmentRow,
): Promise<Uint8Array | null> {
  if (row.status !== "ready") return null;
  const admin = createAdminSupabaseClient();
  const downloaded = await admin.storage.from(row.bucket).download(row.storage_path);
  if (downloaded.error || !downloaded.data) return null;
  return new Uint8Array(await downloaded.data.arrayBuffer());
}

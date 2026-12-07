import { resolve as aliasResolve } from "../../../features/contact-collect/voice-reading.alias-hook.mjs";

const FAKED = new Set([
  "@/shared/lib/supabase/admin",
  "@/shared/services/account-delete",
  "@/shared/services/attachment-api",
  "@/shared/services/note-receipts",
  "@/shared/services/notes-server",
  "@/shared/services/product-stats-record",
]);

/** The purge and the Delete account route run as they are; the database, storage and account deletion are replaced. */
export async function resolve(specifier, context, next) {
  if (FAKED.has(specifier)) return next(new URL("./fakes.mjs", import.meta.url).href, context);
  if (specifier === "next/server") return next("next/server.js", context);
  return aliasResolve(specifier, context, next);
}

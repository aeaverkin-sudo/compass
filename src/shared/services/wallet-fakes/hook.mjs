import { resolve as aliasResolve } from "../../../features/contact-collect/voice-reading.alias-hook.mjs";

const FAKES = {
  "@/shared/lib/supabase/admin": "./admin.mjs",
  "@/shared/services/attachment-api": "./attachment-api.mjs",
  "@/shared/services/wallet-pass": "./wallet-pass.mjs",
};

/** The Wallet routes run as they are; only the database, the session, and the pass signer are replaced. */
export async function resolve(specifier, context, next) {
  const fake = FAKES[specifier];
  if (fake) return next(new URL(fake, import.meta.url).href, context);
  if (specifier === "next/server") return next("next/server.js", context);
  return aliasResolve(specifier, context, next);
}

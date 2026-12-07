import { deviceWasRegistered, signInPath } from "@/shared/lib/registered-device";

type Listener = () => void;

/** Sign out or Delete account was tapped in this browser. Kept until the next sign-in. */
const SIGNED_OUT_KEY = "aded-signed-out";
let ready = false;
let registrationRequired = false;
/** What the session check found: not done yet, done, or the server was out of reach. */
let sessionCheck: "pending" | "done" | "unreachable" = "pending";
const listeners = new Set<Listener>();

/** Called once SupabaseSession finishes its first auth check. */
export function markSessionBootstrapComplete() {
  if (ready) return;
  ready = true;
  for (const listener of listeners) listener();
}

export function subscribeSessionBootstrap(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getSessionBootstrapReady() {
  return ready;
}

/** A registered device lost its session. Do not open a new trial. */
export function markRegistrationRequired() {
  if (registrationRequired) return;
  registrationRequired = true;
  for (const listener of listeners) listener();
}

/** A registered session is in place. The expired-login flag must not survive a client navigation. */
export function clearRegistrationRequired() {
  try {
    localStorage.removeItem(SIGNED_OUT_KEY);
  } catch {
    // Private mode can block storage.
  }
  if (!registrationRequired) return;
  registrationRequired = false;
  for (const listener of listeners) listener();
}

export function getRegistrationRequired() {
  return registrationRequired;
}

let registeredNow = false;

/** The session in this tab is a real account, not an anonymous one. */
export function noteRegisteredSession(registered: boolean) {
  if (registeredNow === registered) return;
  registeredNow = registered;
  for (const listener of listeners) listener();
}

export function registeredSession() {
  return registeredNow;
}

/** The session check on this page load has an answer. A camera card skips the check. */
export function settleSessionCheck(result: "done" | "unreachable") {
  if (sessionCheck === result) return;
  sessionCheck = result;
  for (const listener of listeners) listener();
}

export function sessionChecked() {
  return sessionCheck !== "pending";
}

/**
 * The one rule for the working screens: a registered session in this tab, or a
 * registered phone whose session check could not reach the server. An anonymous
 * session, Sign out, Delete account and a lost login are outside.
 */
export function accountAccess() {
  if (registrationRequired) return false;
  if (registeredNow) return true;
  return sessionCheck === "unreachable" && deviceWasRegistered() && !signedOutByHand();
}

/** Sign out or Delete account. Until the next sign-in, the way out is the landing, not Sign in. */
export function noteSignedOutByHand() {
  try {
    localStorage.setItem(SIGNED_OUT_KEY, "1");
  } catch {
    // Private mode can block storage. This page load still leaves to the landing.
  }
  noteRegisteredSession(false);
  markRegistrationRequired();
}

export function signedOutByHand() {
  try {
    return localStorage.getItem(SIGNED_OUT_KEY) === "1";
  } catch {
    return false;
  }
}

/** Where an owner screen sends someone outside: Sign in for a lost login, the landing for everyone else. */
export function outsidePath(options?: { expired?: boolean }) {
  return registrationRequired && !signedOutByHand() ? signInPath(options) : "/";
}

let ignoredSignedOut = 0;

/** The next SIGNED_OUT is ours (sign-out, or the local sign-out before a password sign-in). */
export function ignoreNextSignedOut() {
  ignoredSignedOut += 1;
}

export function consumeSignedOutIgnore() {
  if (ignoredSignedOut <= 0) return false;
  ignoredSignedOut -= 1;
  return true;
}

const OAUTH_REPLACE_LOCAL = "aded-oauth-replace-local";

/** Google sign-in is about to leave the page. The library here stays until that session is real. */
export function markOAuthReplaceLocal() {
  try {
    sessionStorage.setItem(OAUTH_REPLACE_LOCAL, "1");
  } catch {
    // A private tab cannot keep the mark. The return still signs in.
  }
}

/** The Google page was cancelled. Keep what is already on this phone. */
export function cancelOAuthReplaceLocal() {
  try {
    sessionStorage.removeItem(OAUTH_REPLACE_LOCAL);
  } catch {
    // Nothing was stored.
  }
}

/** True once, after a confirmed registered return. An anonymous session must not consume it. */
export function consumeOAuthReplaceLocal() {
  try {
    if (sessionStorage.getItem(OAUTH_REPLACE_LOCAL) !== "1") return false;
    sessionStorage.removeItem(OAUTH_REPLACE_LOCAL);
    return true;
  } catch {
    return false;
  }
}

/**
 * The account itself is gone.
 * A reused or invalid refresh token is not this. That cookie may still belong
 * to a registered browser, and wiping it turns a scan into a new registration.
 */
export function isDeadAuthSession(error: { name?: string; message?: string; code?: string } | null): boolean {
  if (!error || error.name === "AuthSessionMissingError" || error.name === "AuthRetryableFetchError") return false;
  const text = `${error.message ?? ""} ${error.code ?? ""}`.toLowerCase();
  if (text.includes("fetch") || text.includes("network") || text.includes("timeout")) return false;
  return text.includes("does not exist") || text.includes("user not found") || text.includes("user_not_found");
}

/** Drop a Supabase auth blob left behind by a deleted user. */
export function clearStoredAuthTokens() {
  try {
    const keys: string[] = [];
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key && key.startsWith("sb-") && key.endsWith("-auth-token")) keys.push(key);
    }
    for (const key of keys) localStorage.removeItem(key);
  } catch {
    // Private mode can block storage.
  }
}

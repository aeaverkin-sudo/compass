"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { AuthModeToggle } from "@/shared/components/auth-mode-toggle";
import { BackButton } from "@/shared/components/back-button";
import { SectionNumber } from "@/shared/components/section-number";
import { SOCIAL_SIGNIN, SocialSignInRows } from "@/shared/components/social-sign-in-rows";
import { HEADER_ROW_PX, VALUE_AXIS_PX } from "@/shared/layout/axes";
import { SCREEN_TOP_AXIS_PX } from "@main/layout";
import { questionnaireHref } from "@/app/create/door";
import { createBrowserSupabaseClient } from "@/shared/lib/supabase/browser";
import { useSessionBootstrap } from "@/shared/hooks/use-session-bootstrap";
import { clearFillPlace, clearSignInEmail, readSignInEmail, writeSignInEmail } from "@/shared/lib/fill-place";
import { track } from "@/shared/lib/funnel";
import { markRegisteredDevice, rememberAccountEmail, rememberedEmail } from "@/shared/lib/registered-device";
import { clearRegistrationRequired } from "@/shared/lib/session-bootstrap";
import { dropPendingItemUpserts } from "@/shared/services/card-items-sync";
import { dropPendingCardUpserts, forgetLibraryOwner, hydrateCardsFromServer } from "@/shared/services/card-sync";
import { dropPendingNotes } from "@/shared/services/notes-sync";
import { isEventInvitePath, isEventJoinPath, isEventTeamPath } from "@/shared/event/lookup";
import { useAppStore } from "@/shared/store/app-store";

/** A card save, an event invite or join, or a manager invite may pull the person back. Anything else opens the main screen. */
function afterAuthPath(next: string | null) {
  if (next && next.startsWith("/save/") && !next.includes("//") && !next.includes("\\")) return next;
  if (next && (isEventJoinPath(next) || isEventTeamPath(next) || isEventInvitePath(next))) return next;
  return "/main";
}

function rememberLocal() {
  const state = useAppStore.getState();
  return {
    cards: state.cards,
    contactItems: state.contactItems,
    currentCardIndex: state.currentCardIndex,
    user: state.user,
  };
}

function clearLocal() {
  const user = useAppStore.getState().user;
  useAppStore.setState({
    cards: [],
    contactItems: [],
    currentCardIndex: 0,
    user: { ...user, onboarded: true },
  });
}

/** Password sign-in clears the local library first and puts it back if the password is wrong. */
async function enterExistingAccount(signIn: () => Promise<string | null>) {
  dropPendingCardUpserts();
  dropPendingItemUpserts();
  dropPendingNotes();
  const snapshot = rememberLocal();
  clearLocal();
  const error = await signIn();
  if (error) {
    useAppStore.setState(snapshot);
    return error;
  }
  forgetLibraryOwner();
  markRegisteredDevice();
  clearFillPlace();
  clearSignInEmail();
  clearRegistrationRequired();
  await hydrateCardsFromServer();
  return null;
}

function subscribeDevice() {
  return () => {};
}

function subscribeSignInEmail() {
  return () => {};
}

/** Field inside a zone: no underline. The rule between zones is the only line. */
const FIELD =
  "compass-input block w-full border-0 bg-transparent p-0 t-body text-[var(--ink)] caret-[var(--ink)] outline-none placeholder:text-[var(--placeholder)]";
/** Primary action: sky block on A1. Disabled keeps the sky and greys the text. */
const PRIMARY =
  "press border-0 bg-sky px-6 py-3 t-caps text-[var(--ink)] shadow-none disabled:text-[var(--grey)] [-webkit-tap-highlight-color:transparent]";
const UNDERLINE = "underline decoration-[0.5px] underline-offset-[3px]";

function Message({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <p className="mt-6 max-w-xs t-meta text-[var(--ink)]" style={{ marginLeft: VALUE_AXIS_PX }}>
      {text}
    </p>
  );
}

export function RegisterScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const emailed = params.get("email")?.trim() ?? "";
  const storedEmail = useSyncExternalStore(subscribeDevice, rememberedEmail, () => "");
  const draftedEmail = useSyncExternalStore(subscribeSignInEmail, readSignInEmail, () => null);
  const [email, setEmail] = useState(emailed);
  const [emailEdited, setEmailEdited] = useState(false);
  const signInEmail = emailEdited ? email : emailed || (draftedEmail !== null ? draftedEmail : storedEmail || email);
  const [emailLink, setEmailLink] = useState(emailed);
  if (emailed !== emailLink) {
    setEmailLink(emailed);
    if (emailed) setEmail(emailed);
  }
  const [password, setPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(
    params.get("expired") === "1" ? "Session expired. Sign in." : params.get("error"),
  );
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const nextPath = afterAuthPath(params.get("next"));
  const sessionExpired = params.get("expired") === "1";
  const nextRaw = params.get("next");
  const sessionReady = useSessionBootstrap();

  useEffect(() => {
    if (sessionExpired || !sessionReady) return;
    let cancelled = false;
    // The page load already checked the session once. Reading it here does not
    // refresh the token a second time.
    void createBrowserSupabaseClient()
      .auth.getSession()
      .then(({ data }) => {
        if (cancelled) return;
        const signedIn = data.session?.user;
        if (!signedIn || signedIn.is_anonymous) return;
        router.replace(afterAuthPath(nextRaw));
      });
    return () => {
      cancelled = true;
    };
  }, [sessionExpired, sessionReady, nextRaw, router]);

  useEffect(() => {
    if (!emailed) return;
    const draft = readSignInEmail();
    if (draft !== null && draft !== emailed) clearSignInEmail();
  }, [emailed]);

  useEffect(() => {
    if (!emailed && draftedEmail !== null) emailRef.current?.focus();
    else if (emailed || storedEmail) passwordRef.current?.focus();
    else emailRef.current?.focus();
    track("signin_view");
  }, [emailed, draftedEmail, storedEmail]);

  const submitPassword = async () => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    const error = await enterExistingAccount(async () => {
      const supabase = createBrowserSupabaseClient();
      const { error: signError } = await supabase.auth.signInWithPassword({
        email: signInEmail.trim(),
        password: password,
      });
      return signError?.message ?? null;
    });
    setBusy(false);
    if (error) {
      setMessage(error);
      return;
    }
    rememberAccountEmail(signInEmail);
    clearFillPlace();
    router.replace(nextPath);
  };

  const forgotPassword = async () => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/auth/email/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: signInEmail.trim() }),
      });
      const body = (await response.json()) as { error?: string; ok?: boolean };
      if (!response.ok) {
        setMessage(body.error ?? "Could not send the link");
        return;
      }
      setMessage("Check your email for a reset link.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not send the link");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="compass-main h-dvh overflow-y-auto bg-white px-[var(--gutter)] pb-[max(2.5rem,env(safe-area-inset-bottom))] text-[#111]">
      <BackButton fallbackHref="/" onBack={() => router.replace("/")} />
      <AuthModeToggle
        mode="in"
        signUpHref={questionnaireHref(params.get("next"), params.get("email"))}
        signInHref="/register?signin=1"
      />
      <div
        aria-hidden
        className="mb-[12px] shrink-0"
        style={{
          height: `calc(env(safe-area-inset-top) + ${SCREEN_TOP_AXIS_PX}px + ${HEADER_ROW_PX / 2}px + 16px + ${HEADER_ROW_PX}px)`,
        }}
      />
      {SOCIAL_SIGNIN ? (
        <section className="grid grid-cols-[86px_minmax(0,1fr)] items-start gap-x-[14px] border-b border-[var(--rule)] py-[18px]">
          <div className="min-w-0">
            <SectionNumber value="01" />
            <span className="mt-[6px] block t-label text-[var(--grey)]">With</span>
          </div>
          <div className="min-w-0">
            <SocialSignInRows from="signin" next={params.get("next")} />
          </div>
        </section>
      ) : null}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submitPassword();
        }}
      >
        <section className="grid grid-cols-[86px_minmax(0,1fr)] items-start gap-x-[14px] py-[18px]">
          <div className="min-w-0">
            <SectionNumber value={SOCIAL_SIGNIN ? "02" : "01"} />
            <span className="mt-[6px] block t-label text-[var(--grey)]">Email</span>
          </div>
          <div className="min-w-0">
            <div className="border-b border-[var(--rule)] pb-[3px]">
              <input
                id="signin-email"
                ref={emailRef}
                type="email"
                autoCapitalize="none"
                autoComplete="username"
                name="username"
                aria-label="Email"
                placeholder="name@mail.com"
                value={signInEmail}
                onChange={(event) => {
                  setEmailEdited(true);
                  setEmail(event.target.value);
                  writeSignInEmail(event.target.value);
                }}
                className={FIELD}
              />
            </div>
            <span className="mt-[14px] flex min-w-0 items-center gap-2 border-b border-[var(--rule)] pb-[3px]">
              <input
                id="signin-password"
                ref={passwordRef}
                type={passwordVisible ? "text" : "password"}
                autoCapitalize="none"
                autoComplete="current-password"
                name="password"
                aria-label="Password"
                placeholder="Password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className={FIELD}
              />
              <button
                type="button"
                aria-label={passwordVisible ? "Hide password" : "Show password"}
                className="shrink-0 border-0 bg-transparent p-0 text-[var(--ink)]"
                onClick={() => setPasswordVisible((current) => !current)}
              >
                {passwordVisible ? <Eye className="size-4" strokeWidth={1.5} /> : <EyeOff className="size-4" strokeWidth={1.5} />}
              </button>
            </span>
            <p className="mt-2 t-meta text-[var(--grey)]">
              Use the password you set. If you forgot it, reset it below.
            </p>
            <button type="submit" disabled={busy} className={`${PRIMARY} mt-[18px] w-full`}>
              Sign in
            </button>
            <p className="mt-4 t-meta text-[var(--ink)]">
              <button
                type="button"
                disabled={busy}
                onClick={() => void forgotPassword()}
                className={`${UNDERLINE} disabled:text-[var(--grey)]`}
                style={{ textDecorationColor: "rgba(17,17,17,0.4)" }}
              >
                Forgot password
              </button>
            </p>
          </div>
        </section>
      </form>
      <Message text={message} />
    </main>
  );
}

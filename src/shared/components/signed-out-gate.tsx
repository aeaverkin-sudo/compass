"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAccountAccess, useRegistrationRequired, useSessionBootstrap } from "@/shared/hooks/use-session-bootstrap";
import { useStoreHydrated } from "@/shared/hooks/use-store-hydrated";
import { signInPath } from "@/shared/lib/registered-device";
import { signedOutHere } from "@/shared/lib/session-bootstrap";

/**
 * An owner screen. Blank until the session check is done, then the screen for a
 * signed-in account. A lost login goes to Sign in; everyone else to the landing.
 */
export function SignedOutGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const hydrated = useStoreHydrated();
  const sessionReady = useSessionBootstrap();
  const needsSignIn = useRegistrationRequired();
  const inside = useAccountAccess();

  useEffect(() => {
    if (!hydrated || !sessionReady || inside) return;
    router.replace(needsSignIn && !signedOutHere() ? signInPath() : "/");
  }, [hydrated, sessionReady, needsSignIn, inside, router]);

  if (!hydrated || !sessionReady || !inside) {
    return <div className="fixed inset-0 bg-white" aria-hidden />;
  }
  return children;
}

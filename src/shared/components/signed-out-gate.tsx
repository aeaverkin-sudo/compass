"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAccountAccess, useSessionChecked } from "@/shared/hooks/use-session-bootstrap";
import { useStoreHydrated } from "@/shared/hooks/use-store-hydrated";
import { outsidePath } from "@/shared/lib/session-bootstrap";

/**
 * An owner screen. Blank until the session check is done, then the screen for a
 * signed-in account. A lost login goes to Sign in; everyone else to the landing.
 */
export function SignedOutGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const hydrated = useStoreHydrated();
  const checked = useSessionChecked();
  const inside = useAccountAccess();

  useEffect(() => {
    if (!hydrated || !checked || inside) return;
    router.replace(outsidePath());
  }, [hydrated, checked, inside, router]);

  if (!hydrated || !checked || !inside) {
    return <div className="fixed inset-0 bg-white" aria-hidden />;
  }
  return children;
}

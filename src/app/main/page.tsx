"use client";

import { useEffect, useLayoutEffect } from "react";
import { useRouter } from "next/navigation";
import { MainScreen } from "@main/components/main-screen";
import { ConsentRefresh } from "@/shared/components/consent-refresh";
import { useCardsHydrated } from "@/shared/hooks/use-cards-hydrated";
import { useAccountAccess, useRegistrationRequired, useSessionChecked } from "@/shared/hooks/use-session-bootstrap";
import { useStoreHydrated } from "@/shared/hooks/use-store-hydrated";
import { deviceWasRegistered } from "@/shared/lib/registered-device";
import { outsidePath } from "@/shared/lib/session-bootstrap";
import { useAppStore } from "@/shared/store/app-store";

function applyMainChrome() {
  document.documentElement.classList.add("compass-ready");

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute("content", "#c5e8f7");
  }
}

export default function MainPage() {
  const router = useRouter();
  const hydrated = useStoreHydrated();
  const checked = useSessionChecked();
  const needsSignIn = useRegistrationRequired();
  const cardsReady = useCardsHydrated();
  const onboarded = useAppStore((state) => state.user.onboarded);
  const cardCount = useAppStore((state) => state.cards.length);
  const hasCards = cardCount > 0;
  // Signed in is inside, with or without a portfolio. Only Sign out leaves.
  const inside = useAccountAccess();
  // A registered phone draws its stored cards at once; the session check and the server pull catch up behind.
  // Once the check answers, only the access rule keeps them on screen.
  const cached = hydrated && onboarded && hasCards && (inside || (!checked && !needsSignIn && deviceWasRegistered()));

  useLayoutEffect(() => {
    applyMainChrome();
  }, []);

  // A client arrival from / replaces the status-bar color after the layout pass.
  useEffect(() => {
    applyMainChrome();
  }, []);

  useEffect(() => {
    if (!hydrated || !checked || inside) return;
    router.replace(outsidePath({ expired: true }));
  }, [hydrated, checked, inside, router]);

  if (!cached && (!hydrated || !checked || !cardsReady || !inside)) {
    return <div className="compass-main fixed inset-y-0 bg-background" aria-hidden />;
  }

  return (
    <>
      <MainScreen />
      <ConsentRefresh />
    </>
  );
}

"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PosterWallLanding } from "@landing/components/poster-wall-landing";
import { useAccountAccess, useSessionBootstrap } from "@/shared/hooks/use-session-bootstrap";
import { useStoreHydrated } from "@/shared/hooks/use-store-hydrated";
import { homeEntryHref, isInstalledApp } from "@/shared/lib/home-entry";

export default function Home() {
  const router = useRouter();
  const hydrated = useStoreHydrated();
  const sessionReady = useSessionBootstrap();
  const inside = useAccountAccess();
  const [installed, setInstalled] = useState<boolean | null>(null);
  const gate = { hydrated, sessionReady, inside };

  useEffect(() => {
    setInstalled(isInstalledApp());
  }, []);

  useEffect(() => {
    if (installed !== true) return;
    const href = homeEntryHref({ hydrated, sessionReady, inside });
    // A signed-out phone stays on the landing. The button opens Sign up.
    if (href !== "/main") return;
    router.replace(href);
  }, [installed, hydrated, sessionReady, inside, router]);

  if (installed === false) return <PosterWallLanding />;
  if (installed === true && homeEntryHref(gate) === "/create") return <PosterWallLanding />;
  return <div className="fixed inset-0 bg-white" aria-hidden />;
}

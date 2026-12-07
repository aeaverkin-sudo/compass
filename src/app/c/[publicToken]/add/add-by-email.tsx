"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ScreenHeader } from "@/shared/components/screen-header";
import { VALUE_AXIS_PX } from "@/shared/layout/axes";
import { getSessionBootstrapReady, subscribeSessionBootstrap } from "@/shared/lib/session-bootstrap";
import { createBrowserSupabaseClient } from "@/shared/lib/supabase/browser";
import { hydrateCardsFromServer } from "@/shared/services/card-sync";
import { useAppStore } from "@/shared/store/app-store";
import { clearLocal } from "../../../e/[code]/invite-actions";

const OWNER_KEY = "aded-library-owner";

function readOwnerMark() {
  try {
    return localStorage.getItem(OWNER_KEY);
  } catch {
    return null;
  }
}

function writeOwnerMark(raw: string | null) {
  try {
    if (raw === null) localStorage.removeItem(OWNER_KEY);
    else localStorage.setItem(OWNER_KEY, raw);
  } catch {
    // Private mode keeps whatever the page still has.
  }
}

const EXPIRED = "This link has expired. Open the card and save it again.";

/** Opens an emailed add link. The bare /c/.../add address redirects to /save on the server. */
export function AddByEmail({
  token,
  name,
  hash,
  kind,
}: {
  token: string;
  name: string;
  hash: string;
  kind: "magiclink" | "invite";
}) {
  const router = useRouter();
  const savePath = `/save/${encodeURIComponent(token)}`;
  const cardPath = `/c/${encodeURIComponent(token)}`;
  const ready = useSyncExternalStore(subscribeSessionBootstrap, getSessionBootstrapReady, () => false);
  const ran = useRef(false);
  const [opening, setOpening] = useState(true);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!hash || !ready || ran.current) return;
    ran.current = true;
    void (async () => {
      const state = useAppStore.getState();
      const snapshot = {
        cards: state.cards,
        contactItems: state.contactItems,
        currentCardIndex: state.currentCardIndex,
        user: state.user,
      };
      const ownerMark = readOwnerMark();
      clearLocal();
      const signed = await createBrowserSupabaseClient().auth.verifyOtp({ token_hash: hash, type: kind });
      if (signed.error) {
        useAppStore.setState(snapshot);
        writeOwnerMark(ownerMark);
        setOpening(false);
        setMessage(EXPIRED);
        return;
      }
      await hydrateCardsFromServer();
      router.replace(savePath);
    })();
  }, [hash, kind, ready, router, savePath]);

  if (opening) {
    return (
      <main className="compass-main flex h-dvh w-full items-center justify-center bg-white px-[var(--gutter)] text-[var(--ink)]">
        <p className="m-0 text-center t-meta text-[var(--grey)]">Adding {name} to your network…</p>
      </main>
    );
  }

  return (
    <main className="compass-main flex h-dvh flex-col overflow-y-auto bg-white px-[var(--gutter)] pb-12 text-[var(--ink)]">
      <ScreenHeader title="Add to My Network" fallbackHref={cardPath} />
      <div style={{ paddingLeft: VALUE_AXIS_PX }}>
        {message ? <p className="mt-[18px] max-w-xs t-meta">{message}</p> : null}
        <div className="mt-10 flex max-w-xs flex-col gap-3 t-meta text-[var(--grey)]">
          <Link href={cardPath} className="underline">
            Back to the card
          </Link>
          <Link href={`/register?signin=1&next=${encodeURIComponent(savePath)}`} className="underline">
            Sign in with password
          </Link>
        </div>
      </div>
    </main>
  );
}

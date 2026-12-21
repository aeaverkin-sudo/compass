"use client";

import { Share } from "lucide-react";
import { cn } from "@/lib/utils";
import { claimShare, flushNotesSync } from "@/shared/services/notes-sync";
import { publicCardUrl, publicCardUrlWithNote } from "@/shared/services/public-card-url";
import { shareCardChoice } from "@/shared/services/save-public-card-pdf";
import { useAppStore } from "@/shared/store/app-store";
import type { Card } from "@/shared/types";

/** Owner share from the rail. The public card has no share control. */
export function useCardShare(card: Card) {
  const primeShare = () => {
    flushNotesSync(card.id);
  };

  const handleShare = () => {
    const live = useAppStore.getState().cards.find((entry) => entry.id === card.id) ?? card;
    const token = live.publicToken;
    if (!token) return;
    const title = live.displayName.trim() || "Portfolio";
    // The tap is the send. iOS often reports a Telegram or AirDrop handoff as cancelled,
    // so the note leaves the card before the sheet answers. Closing the sheet does the same.
    const code = claimShare(live);
    if (code) {
      useAppStore.setState({
        cards: useAppStore.getState().cards.map((entry) =>
          entry.id === live.id ? { ...entry, nextScanAddons: [] } : entry,
        ),
      });
    }
    const url = code ? publicCardUrlWithNote(live, code) : publicCardUrl(live);
    void fetch("/api/network/share", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cardId: live.id }),
    });
    void shareCardChoice({ title, url });
  };

  return { primeShare, handleShare };
}

export function CardShareControl({
  onShare,
  onPrepareShare,
  size = 16.2,
  stroke = 0.9,
  className,
}: {
  card: Card;
  onShare?: () => void;
  onPrepareShare?: () => void;
  size?: number;
  stroke?: number;
  className?: string;
}) {
  const icon = <Share size={size} strokeWidth={stroke} aria-hidden />;

  if (!onShare) {
    return <span className={cn("flex size-11 items-center justify-start text-current", className)}>{icon}</span>;
  }

  return (
    <button
      type="button"
      data-no-swipe
      aria-label="Share"
      onPointerDown={onPrepareShare}
      onClick={onShare}
      className={cn(
        "flex size-11 items-center justify-start text-current outline-none",
        className,
      )}
    >
      {icon}
    </button>
  );
}

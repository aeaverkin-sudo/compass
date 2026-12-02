"use client";

import { memo, useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { cn } from "@/lib/utils";
import { subscribeLiveQrPulse } from "@/shared/lib/live-qr-pulse";
import { useAppStore } from "@/shared/store/app-store";
import { QR_COLOR, BROWSE_QR_SIZE, layoutTop } from "../layout";

type QrZoneProps = {
  url: string;
  visible: boolean;
  topOffsetPx: number;
  /** Compact header: below 1. */
  scale?: number;
};

/** Only the QR on the screen carries this. A shared link and a printed sheet do not. */
function liveQrUrl(url: string) {
  if (!url || /(?:\?|&)(?:src|via)=qr(?:&|$)/.test(url)) return url;
  return `${url}${url.includes("?") ? "&" : "?"}src=qr`;
}

export const QrZone = memo(function QrZone({ url, visible, topOffsetPx, scale = 1 }: QrZoneProps) {
  const size = Math.round(BROWSE_QR_SIZE * scale);
  const currentCardId = useAppStore((state) => state.cards[state.currentCardIndex]?.id ?? "");
  const monochrome = useAppStore((state) => state.user.monochrome);
  const [breathe, setBreathe] = useState(false);
  const playingRef = useRef(false);

  useEffect(() => {
    return subscribeLiveQrPulse((cardId) => {
      if (!visible || cardId !== currentCardId) return;
      if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        return;
      }
      // One breath per batch: ignore while the current pass is still running.
      if (playingRef.current) return;
      playingRef.current = true;
      setBreathe(true);
    });
  }, [currentCardId, visible]);

  return (
    <div
      data-qr-zone
      className="pointer-events-none absolute inset-x-0 flex justify-center"
      style={{ top: layoutTop(topOffsetPx), height: size }}
      aria-hidden={!visible}
    >
      {visible ? (
        <div
          className={cn(breathe && "compass-qr-breathe")}
          onAnimationEnd={() => {
            playingRef.current = false;
            setBreathe(false);
          }}
        >
          <QRCodeSVG
            value={liveQrUrl(url)}
            size={size}
            level="H"
            fgColor={monochrome ? "#000000" : QR_COLOR}
            bgColor="#FFFFFF"
          />
        </div>
      ) : null}
    </div>
  );
});

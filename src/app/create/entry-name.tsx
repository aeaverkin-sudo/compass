"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { HeroName } from "@/shared/components/hero-name";
import { RequiredStar } from "./entry-zones";

const HINT = "Name or portfolio title";
const HINT_MAX_PX = 15.5;
const HINT_MIN_PX = 8;

export function EntryName({
  value,
  live,
  marked = false,
  onChange,
  onTouch,
}: {
  value: string;
  /** A suggested name is full size and grey until a row is touched. */
  live: boolean;
  /** Empty required name, after Create was tapped. The questionnaire does not pass this. */
  marked?: boolean;
  onChange: (value: string) => void;
  onTouch: () => void;
}) {
  const suggested = Boolean(value.trim() && !live);
  const shown = value;
  const hint = shown.length === 0;
  const lineRef = useRef<HTMLDivElement>(null);
  const [hintPx, setHintPx] = useState(HINT_MAX_PX);

  useLayoutEffect(() => {
    if (!hint) return;
    const line = lineRef.current;
    if (!line) return;
    const fit = () => {
      const previous = line.style.fontSize;
      line.style.fontSize = `${HINT_MAX_PX}px`;
      const limit = line.clientWidth;
      const used = line.scrollWidth;
      line.style.fontSize = previous;
      const next =
        limit > 8 && used > limit + 0.5
          ? Math.max(HINT_MIN_PX, HINT_MAX_PX * ((limit - 1) / used))
          : HINT_MAX_PX;
      setHintPx((current) => (Math.abs(current - next) < 0.25 ? current : next));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(line);
    return () => observer.disconnect();
  }, [hint, marked]);

  const linePx = hintPx * 1.45;

  return (
    <label
      data-entry-name=""
      className="relative flex h-full min-w-0 max-w-full flex-1 flex-col justify-end overflow-x-hidden"
      onFocusCapture={onTouch}
    >
      <div className={hint ? "relative w-full min-w-0 max-w-full" : "absolute inset-0 min-w-0 overflow-x-hidden"}>
        {hint ? (
          <div
            ref={lineRef}
            aria-hidden
            className={cn(
              "pointer-events-none whitespace-nowrap border-b border-[var(--rule)] pb-[3px]",
              marked ? "text-[#E23B2F]" : "text-[var(--placeholder)]",
            )}
            style={{ fontSize: hintPx, lineHeight: 1.45, fontWeight: 400, letterSpacing: "-0.015em" }}
          >
            {HINT}
            <RequiredStar className="text-[length:1em]!" />
          </div>
        ) : null}
        <div
          className={hint ? "absolute inset-x-0 top-0" : "flex h-full min-h-0 min-w-0 flex-col overflow-x-hidden"}
          style={hint ? { height: linePx } : undefined}
        >
          <HeroName
            value={shown}
            onChange={onChange}
            placeholder=""
            ruled
            emptyPx={hintPx}
            tone={suggested ? "placeholder" : "ink"}
          />
        </div>
      </div>
    </label>
  );
}

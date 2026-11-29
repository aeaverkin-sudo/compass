"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { clampNameLines } from "@/shared/components/name-or-title-field";

/** One letter starts here; from the third it shrinks to the name column. */
const HERO_NAME_MAX_PX = 78;
/** Clear space after the descenders, before the role. */
const HERO_ROLE_GAP_PX = 4;
/**
 * Ink of g/y/p below a line-height of 1.
 * Helvetica Neue 600, "greg" at 78px: the tail ends 7px under the line box.
 */
const HERO_DESCENDER_OVERFLOW = 0.09;

/** The box a fitted name occupies, including the descender under the last line. */
export function heroNameBoxPx(size: number, lines = 1, roleBelow = false) {
  const descender = size * HERO_DESCENDER_OVERFLOW;
  return size * lines + descender + (roleBelow ? HERO_ROLE_GAP_PX : 0);
}

function splitHeroLines(name: string, maxLines: number) {
  const parts = name.split("\n");
  if (parts.length === 1) return [name];
  return [...parts.slice(0, maxLines - 1), parts.slice(maxLines - 1).join("")];
}

/** Keeps the first lines and joins the rest into the last one. */
export function clampHeroLines(value: string, maxLines: number) {
  const parts = value.split("\n");
  if (parts.length <= maxLines) return value;
  return [...parts.slice(0, maxLines - 1), parts.slice(maxLines - 1).join(" ")].join("\n");
}

function textWidth(text: string, size: number, weight: number) {
  const probe = document.createElement("span");
  probe.textContent = text;
  probe.style.cssText = `position:absolute;left:-9999px;white-space:pre;font-family:${getComputedStyle(document.body).fontFamily};font-weight:${weight};font-size:${size}px;line-height:1;letter-spacing:${weight === 600 ? "-1px" : "0px"}`;
  document.body.appendChild(probe);
  const width = probe.getBoundingClientRect().width;
  probe.remove();
  return width;
}

function fitToWidth(text: string, width: number, weight: number, max: number, min: number) {
  if (!width) return min;
  let lo = min;
  let hi = max;
  for (let step = 0; step < 14; step += 1) {
    const mid = (lo + hi) / 2;
    if (textWidth(text, mid, weight) <= width) lo = mid;
    else hi = mid;
  }
  return lo;
}

export function HeroName({
  value,
  onChange,
  roleBelow,
  placeholder = "Name or portfolio title",
  maxLines = 2,
  align = "bottom",
  ruled = false,
  emptyPx,
  tone = "ink",
  locked = false,
  measureWidthPx,
  measureHeightPx,
  maxPx,
}: {
  value: string;
  onChange?: (displayName: string) => void;
  /** Drawn exactly as the field, but it cannot be touched. */
  locked?: boolean;
  /** Reserve the descender and a gap so the role sits clear of g, y, p. */
  roleBelow?: boolean;
  placeholder?: string;
  maxLines?: number;
  /** Center puts the lines themselves, without the descender pad, on the middle of the photo. */
  align?: "bottom" | "center";
  /** Questionnaire only: two writing lines, each with a thin black rule. */
  ruled?: boolean;
  /** Empty questionnaire caret. Absent keeps the 15.5px hint. */
  emptyPx?: number;
  /** A suggested name is the same size, drawn grey until the row is touched. */
  tone?: "ink" | "placeholder";
  /**
   * Fit letters to this width instead of the box.
   * New Contact draws a full-width rule, but the name still sizes as it did beside the photo.
   */
  measureWidthPx?: number;
  /** Fit letters to this height instead of the box, so a short empty row does not shrink the name. */
  measureHeightPx?: number;
  /** Cap the hero size. Other screens keep the 78px maximum. */
  maxPx?: number;
}) {
  const centered = align === "center";
  const boxRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(16);
  const [wrapWord, setWrapWord] = useState(false);
  const lines = splitHeroLines(value, maxLines);
  const empty = value.length === 0;
  const broken = value.includes("\n");
  const twoLines = broken || wrapWord;
  const lineCount = broken ? lines.length : wrapWord ? 2 : 1;
  const clamp = (next: string) => (maxLines === 2 ? clampNameLines(next) : clampHeroLines(next, maxLines));
  const full = value.split("\n").length >= maxLines;

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const fit = () => {
      const max = maxPx && maxPx > 0 ? maxPx : HERO_NAME_MAX_PX;
      const width = measureWidthPx && measureWidthPx > 0 ? measureWidthPx : box.clientWidth;
      if (!value) {
        setWrapWord(false);
        setSize(fitToWidth(placeholder, Math.max(0, width - 4), 400, 19, 8));
        return;
      }
      const parts = splitHeroLines(value, maxLines);
      const measured = value.includes("\n") ? parts.filter((line) => line.length > 0) : [value];
      const count = value.includes("\n") ? parts.length : 1;
      const widthSize = measured.reduce(
        (tightest, line) => Math.min(tightest, fitToWidth(line, Math.max(0, width - 2), 600, max, 8)),
        max,
      );
      const gap = roleBelow ? HERO_ROLE_GAP_PX : 0;
      const heightBox = measureHeightPx && measureHeightPx > 0 ? measureHeightPx : box.clientHeight;
      const heightSize = Math.max(8, (heightBox - gap) / (count + HERO_DESCENDER_OVERFLOW));
      let next = Math.min(max, widthSize, heightSize);
      // The span measure stops a hair inside the column. The textarea still paints about half a glyph past it.
      if (ruled && heightBox > 40) {
        const area = box.querySelector("textarea");
        if (area instanceof HTMLTextAreaElement && width > 0) {
          area.style.fontWeight = "600";
          area.style.letterSpacing = "-1px";
          area.style.lineHeight = "1";
          area.style.fontSize = `${next}px`;
          const column = box.closest("[data-entry-name]");
          const limit =
            measureWidthPx && measureWidthPx > 0
              ? measureWidthPx
              : column instanceof HTMLElement
                ? column.clientWidth
                : area.clientWidth;
          const used = area.scrollWidth;
          if (limit > 8 && used > limit + 0.5) {
            const ratio = (limit - 1) / used;
            if (ratio > 0.75) next = Math.max(8, next * ratio);
          }
        }
      }
      setWrapWord(false);
      setSize(next);
      const area = box.querySelector("textarea");
      if (area) {
        area.scrollTop = 0;
        area.scrollLeft = 0;
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    const onTurn = () => fit();
    window.addEventListener("orientationchange", onTurn);
    void document.fonts?.ready.then(fit);
    return () => {
      observer.disconnect();
      window.removeEventListener("orientationchange", onTurn);
    };
  }, [maxLines, maxPx, measureHeightPx, measureWidthPx, placeholder, roleBelow, ruled, value]);

  const descender = size * HERO_DESCENDER_OVERFLOW;
  const rolePad = descender + (roleBelow ? HERO_ROLE_GAP_PX : 0);
  /** Empty questionnaire: the caret uses the t-body hint, not the hero size. */
  const hintLine = ruled && empty;
  const hintPx = emptyPx && emptyPx > 0 ? emptyPx : 15.5;
  const lineStyle = hintLine
    ? {
        fontSize: hintPx,
        lineHeight: 1.45,
        fontWeight: 400,
        letterSpacing: "-0.015em",
        boxSizing: "border-box" as const,
        height: hintPx * 1.45,
        padding: 0,
      }
    : {
        fontSize: size,
        lineHeight: 1,
        fontWeight: empty ? 400 : 600,
        letterSpacing: empty ? "0px" : "-1px",
        boxSizing: "border-box" as const,
        height: size * (empty ? 1 : lineCount) + rolePad,
        paddingBottom: rolePad,
        ...(centered ? { marginBottom: -rolePad } : {}),
      };

  const holdScroll = (node: HTMLTextAreaElement) => {
    const scroller = node.closest<HTMLElement>(".compass-card-scroll");
    const top = scroller?.scrollTop ?? 0;
    const pin = () => {
      if (scroller) scroller.scrollTop = top;
      window.scrollTo(0, 0);
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    };
    pin();
    requestAnimationFrame(pin);
    window.addEventListener("scroll", pin, { passive: true });
    window.visualViewport?.addEventListener("scroll", pin);
    window.visualViewport?.addEventListener("resize", pin);
    const stop = () => {
      window.removeEventListener("scroll", pin);
      window.visualViewport?.removeEventListener("scroll", pin);
      window.visualViewport?.removeEventListener("resize", pin);
      node.removeEventListener("blur", stop);
    };
    node.addEventListener("blur", stop);
  };

  return (
    <div
      ref={boxRef}
      data-card-content
      className={cn(
        "relative flex w-full min-w-0 overflow-x-hidden overflow-y-visible",
        measureHeightPx && measureHeightPx > 0 ? "h-auto shrink-0" : "min-h-0 flex-1",
        centered ? "items-center" : "items-end",
      )}
    >
      {onChange ? (
        <>
        {empty && !ruled ? (
          <span
            aria-hidden
            className={cn(
              "pointer-events-none absolute left-0 whitespace-nowrap border-b-[0.5px] border-[#D0D0D0] pb-px text-[var(--placeholder)]",
              centered && "top-1/2 -translate-y-1/2",
            )}
            style={{ fontSize: size, fontWeight: 400, lineHeight: 1, bottom: centered ? undefined : descender }}
          >
            {placeholder}
          </span>
        ) : null}
        <textarea
          value={value}
          rows={maxLines}
          enterKeyHint="enter"
          placeholder=""
          readOnly={locked}
          tabIndex={locked ? -1 : undefined}
          aria-label={placeholder}
          autoCapitalize="words"
          autoCorrect="off"
          spellCheck={false}
          data-no-swipe
          onChange={(event) => {
            event.currentTarget.scrollTop = 0;
            event.currentTarget.scrollLeft = 0;
            onChange(clamp(event.target.value));
          }}
          onFocus={(event) => {
            if (ruled) return;
            holdScroll(event.currentTarget);
          }}
          onPointerDown={(event) => event.stopPropagation()}
          onBeforeInput={(event) => {
            const native = event.nativeEvent;
            if (native.inputType !== "insertLineBreak") return;
            event.preventDefault();
            event.stopPropagation();
            if (full) return;
            const start = event.currentTarget.selectionStart ?? value.length;
            const end = event.currentTarget.selectionEnd ?? start;
            onChange(clamp(`${value.slice(0, start)}\n${value.slice(end)}`));
          }}
          onKeyDownCapture={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key !== "Enter") return;
            event.preventDefault();
            if (full) return;
            const start = event.currentTarget.selectionStart ?? value.length;
            const end = event.currentTarget.selectionEnd ?? start;
            onChange(clamp(`${value.slice(0, start)}\n${value.slice(end)}`));
          }}
          onClick={(event) => event.stopPropagation()}
          className={cn(
            "compass-input m-0 block w-full max-h-full min-h-0 max-w-full resize-none overflow-x-hidden overflow-y-visible bg-transparent p-0 text-left whitespace-pre text-[var(--ink)] outline-none",
            ruled && "min-w-0",
            locked && "pointer-events-none select-none",
          )}
          style={
            empty
              ? { ...lineStyle, color: "transparent", caretColor: "var(--ink)" }
              : tone === "placeholder"
                ? { ...lineStyle, color: "var(--placeholder)", caretColor: "var(--placeholder)" }
                : lineStyle
          }
        />
        </>
      ) : (
        <div
          className={cn(
            "w-full overflow-x-hidden overflow-y-visible text-left text-[var(--ink)]",
            wrapWord ? "whitespace-pre-wrap break-all" : "whitespace-nowrap",
          )}
          style={tone === "placeholder" && !empty ? { ...lineStyle, color: "var(--placeholder)" } : lineStyle}
        >
          {empty ? (
            <div className="whitespace-nowrap border-b-[0.5px] border-[#D0D0D0] pb-px text-[var(--placeholder)]">{placeholder}</div>
          ) : twoLines ? (
            lines.map((line, index) => (
              <div key={index} className="whitespace-nowrap">
                {line || "\u00a0"}
              </div>
            ))
          ) : (
            <div className="whitespace-nowrap">{value}</div>
          )}
        </div>
      )}
    </div>
  );
}

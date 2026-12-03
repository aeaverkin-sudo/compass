"use client";

import { Ellipsis, X } from "lucide-react";
import { MarkPlus } from "@/shared/components/mark-plus";
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { cn } from "@/lib/utils";
import { hasLightEdges, photoSlotLookClass, type PhotoLook, type StoredPhotoLook } from "@/shared/lib/photo-look";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { useLongPress } from "@/shared/hooks/use-long-press";
import { emptyPhotoDecision, type HeaderTap } from "@/shared/lib/header-tap";
import { openNativePhotoPicker } from "./photo-input-utils";

export const LANDING_PHOTO_SIZE_PX = 149.76;
const LONG_PRESS_MS = 800;

/** Soft corners — same ratio as browse card (13 / 118). */
export function photoRadiusForSize(sizePx: number) {
  return Math.round((13 / 118) * sizePx);
}

export type { PhotoLook };
export { photoSlotLookClass };

type PhotoSlotPickerProps = {
  photo: string | null;
  onPhotoChange: (photo: string | null, file?: File) => void;
  sizePx?: number;
  borderRadiusPx?: number;
  className?: string;
  surfaceClassName?: string;
  /** When set, the picker does not open and this runs instead. */
  onPickBlocked?: () => void;
  /** Frame, shadow, or `plain` for the flat square. Absent paints no chrome. */
  photoLook?: StoredPhotoLook;
  /** Long-press then offers FRAME and SHADOW. Omitted on the landing page. */
  onPhotoLook?: (look: PhotoLook | null) => void;
  /** The «···» menu, in order. Plain is the slot without a look. Default FRAME and SHADOW, each tapped off again. */
  lookOptions?: readonly LookOption[];
  /** Picks the file itself instead of the photo picker. A short tap on the photo then replaces it. */
  onPick?: () => void;
  /**
   * Empty slot only. Wait this long before opening the picker.
   * A second tap inside the wait cancels it. Absent opens at once.
   */
  pickDelayMs?: number;
};

type LookOption = "plain" | PhotoLook;

export function PhotoSlotPicker({
  photo,
  onPhotoChange,
  sizePx = 118,
  borderRadiusPx = photoRadiusForSize(sizePx),
  className,
  surfaceClassName = "bg-sheet",
  onPickBlocked,
  photoLook,
  onPhotoLook,
  lookOptions,
  onPick,
  pickDelayMs,
}: PhotoSlotPickerProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const pointersDown = useRef(0);
  const pickWait = useRef<HeaderTap | null>(null);
  const pickTimer = useRef<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [controlsLive, setControlsLive] = useState(false);

  const removeIconSize =
    sizePx >= LANDING_PHOTO_SIZE_PX - 1 ? "size-[18px] text-hairline" : "size-[15px] text-hairline";

  const pickPhoto = () => {
    if (onPick) {
      setEditing(false);
      onPick();
      return;
    }
    openNativePhotoPicker(
      (nextPhoto, file) => {
        onPhotoChange(nextPhoto, file);
        setEditing(false);
        if (onPhotoLook && !photoLook) {
          void hasLightEdges(file).then((light) => {
            if (light) onPhotoLook("shadow");
          });
        }
      },
      () => setEditing(false),
    );
  };

  const longPress = useLongPress(() => {
    if (photo) setEditing(true);
  }, LONG_PRESS_MS);

  const clearPickWait = () => {
    if (pickTimer.current !== null) window.clearTimeout(pickTimer.current);
    pickTimer.current = null;
    pickWait.current = null;
  };

  useEffect(() => clearPickWait, []);

  const queueEmptyPick = (event: ReactPointerEvent) => {
    if (!pickDelayMs) return;
    const next = { at: Date.now(), x: event.clientX, y: event.clientY };
    const decision = emptyPhotoDecision({
      first: pickWait.current ?? next,
      second: pickWait.current ? next : null,
      now: next.at,
      waitMs: pickDelayMs,
    });
    if (decision === "cancel") {
      clearPickWait();
      return;
    }
    if (decision === "pick") {
      clearPickWait();
      if (onPickBlocked) {
        onPickBlocked();
        return;
      }
      pickPhoto();
      return;
    }
    pickWait.current = next;
    if (pickTimer.current !== null) window.clearTimeout(pickTimer.current);
    pickTimer.current = window.setTimeout(() => {
      pickTimer.current = null;
      pickWait.current = null;
      if (onPickBlocked) {
        onPickBlocked();
        return;
      }
      pickPhoto();
    }, pickDelayMs);
  };

  useEffect(() => {
    const down = () => {
      pointersDown.current += 1;
    };
    const up = () => {
      pointersDown.current = Math.max(0, pointersDown.current - 1);
    };
    window.addEventListener("pointerdown", down);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, []);

  useEffect(() => {
    if (!editing) return;

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest("[data-slot='dropdown-menu-content']")) return;
      if (!rootRef.current?.contains(target as Node)) {
        setEditing(false);
      }
    };

    document.addEventListener("pointerdown", onPointerDown);
    let cancelArm = false;
    const arm = () => {
      if (cancelArm) return;
      window.setTimeout(() => {
        if (!cancelArm) setControlsLive(true);
      }, 0);
    };
    if (pointersDown.current === 0) arm();
    else {
      window.addEventListener("pointerup", arm, { once: true });
      window.addEventListener("pointercancel", arm, { once: true });
    }
    return () => {
      cancelArm = true;
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", arm);
      window.removeEventListener("pointercancel", arm);
      setControlsLive(false);
    };
  }, [editing]);

  const showPlaceholder = !photo;
  const photoRef = useRef<HTMLImageElement>(null);
  const [photoShown, setPhotoShown] = useState(false);
  useLayoutEffect(() => {
    if (showPlaceholder) {
      setPhotoShown(false);
      return;
    }
    const image = photoRef.current;
    if (image?.complete && image.naturalWidth > 0) setPhotoShown(true);
  }, [showPlaceholder]);

  const slotStyle = {
    width: sizePx,
    height: sizePx,
    borderRadius: borderRadiusPx,
  };

  return (
    <div ref={rootRef} className={cn("relative shrink-0", photoSlotLookClass(photoLook), className)} style={slotStyle}>
      <div
        className={cn(
          "flex size-full items-center justify-center overflow-hidden",
          surfaceClassName,
        )}
        style={{ borderRadius: borderRadiusPx }}
      >
        {showPlaceholder ? (
          <button
            type="button"
            data-card-content
            aria-label={photo ? "Change photo" : "Add photo"}
            onClick={() => {
              if (pickDelayMs) return;
              if (onPickBlocked) {
                onPickBlocked();
                return;
              }
              pickPhoto();
            }}
            onPointerUp={pickDelayMs ? queueEmptyPick : undefined}
            className="flex size-full items-center justify-center transition-opacity active:opacity-80"
          >
            <MarkPlus size={23} className="text-hint" />
          </button>
        ) : (
          <div
            data-card-content
            aria-label="Hold to change photo"
            className="compass-press relative size-full touch-none select-none"
            {...longPress}
            onClick={(event) => {
              longPress.onClick(event);
              if (!event.defaultPrevented && onPick) onPick();
            }}
          >
            {photoShown ? null : <span aria-hidden className="absolute inset-0 bg-[#f3f3f3]" />}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              ref={photoRef}
              src={photo}
              alt=""
              className={cn(
                "relative size-full object-cover transition-opacity duration-[180ms] ease-out motion-reduce:transition-none",
                !photoShown && "opacity-0",
              )}
              draggable={false}
              onLoad={() => setPhotoShown(true)}
              onError={() => setPhotoShown(true)}
            />
          </div>
        )}
      </div>

      {photo && editing ? (
        <div
          data-photo-chrome=""
          className={cn("absolute inset-0 z-10", !controlsLive && "pointer-events-none")}
          onClick={(event) => {
            if (event.target !== event.currentTarget) return;
            setEditing(false);
          }}
        >
          <button
            type="button"
            data-card-content
            aria-label="Change photo"
            onClick={(event) => {
              event.stopPropagation();
              if (onPickBlocked) {
                onPickBlocked();
                return;
              }
              pickPhoto();
            }}
            className="absolute top-1/2 left-1/2 flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center text-[var(--ink)]"
          >
            <MarkPlus size={23} />
          </button>
          {onPhotoLook ? <DropdownMenu>
            <DropdownMenuTrigger
              data-card-content
              aria-label="Photo style"
              className={cn(
                "absolute flex items-center justify-center text-[var(--ink)]",
                sizePx >= LANDING_PHOTO_SIZE_PX - 1
                  ? "-top-[3px] -left-[3px] size-9"
                  : "-top-[1.5px] -left-[1.5px] size-[30px]",
              )}
            >
              <Ellipsis className="size-4" strokeWidth={1.5} aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="bottom" className="min-w-0 px-4 py-3">
              {(lookOptions ?? (["frame", "shadow"] as const)).map((option) => {
                const look = option === "plain" ? undefined : option;
                const chosen = photoLook === look;
                return (
                  <DropdownMenuItem
                    key={option}
                    onSelect={() => onPhotoLook(lookOptions ? (look ?? null) : chosen ? null : (look ?? null))}
                  >
                    <span className={cn("t-body", chosen ? "text-[var(--ink)]" : "text-[var(--grey)]")}>
                      {option.toUpperCase()}
                    </span>
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu> : null}
          <button
            type="button"
            data-card-content
            aria-label="Remove photo"
            onClick={(event) => {
              event.stopPropagation();
              onPhotoChange(null);
              setEditing(false);
            }}
            className={cn(
              "absolute flex items-center justify-center transition-opacity active:opacity-60",
              sizePx >= LANDING_PHOTO_SIZE_PX - 1
                ? "-top-[3px] -right-[3px] size-9"
                : "-top-[1.5px] -right-[1.5px] size-[30px]",
            )}
          >
            <X className={removeIconSize} strokeWidth={1.25} aria-hidden />
          </button>
        </div>
      ) : null}
    </div>
  );
}

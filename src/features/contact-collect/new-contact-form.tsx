"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type PointerEvent } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, FileText, Mic, Scan, X } from "lucide-react";
import { openContactAttachmentPicker, openNativePhotoPicker } from "@landing/components/photo-input-utils";
import { MarkPlus } from "@/shared/components/mark-plus";
import { forgetAnswerRow } from "@/shared/lib/last-answer";
import { ContactIdentityRow } from "@/features/contact-collect/contact-identity-row";
import { TabBand } from "@main/components/tab-band";
import { cn } from "@/lib/utils";
import { clampNameLines } from "@/shared/components/name-or-title-field";
import { PromoteArrow } from "@/shared/components/promote-arrow";
import { ScreenHeader } from "@/shared/components/screen-header";
import { SectionNumber } from "@/shared/components/section-number";
import { SkyToast } from "@/shared/components/sky-toast";
import { useKeyboardLift } from "@/shared/hooks/use-keyboard-lift";
import { photoFileFromDraft } from "@/shared/lib/fill-place";
import { prepareCardPhotoForStorage } from "@/shared/services/attachment-storage";
import { uploadAttachment } from "@/shared/services/attachment-upload";
import { entryLineIsRed } from "@/shared/services/entry-line";
import { detectAttachmentType } from "@/shared/services/portfolio-catalog";
import { joinAbout } from "@/features/contact-collect/about-text";
import {
  aboutSave,
  CONTACT_FILE_LIMIT,
  CONTACT_LINK_LIMIT,
  CONTACT_LINK_MAX,
} from "@/features/contact-collect/contact-files";
import { EarlySwapSheet } from "@/features/contact-collect/early-swap-sheet";
import {
  clearDraftPhoto,
  earlyLinkMatches,
  earlySwapBlocked,
  pickDraftPhoto,
  planEarlyLeave,
  settleDraftPhoto,
  storedDraftPhoto,
} from "@/features/contact-collect/early-swap";
import { earlyLineAddress, type EarlyChannel } from "@/features/contact-collect/pushback";
import {
  clearContactDraft,
  commitContactDraft,
  contactDraftIsEmpty,
  readContactDraft,
  sameStoredDraft,
  writeContactDraft,
  type ContactDraftRecord,
} from "@/features/contact-collect/new-contact-draft";
import { externalLineIsRed } from "@/features/contact-collect/lines";
import { QrScanner } from "@/features/contact-collect/qr-scanner";
import { isIntlPhone, polishContactLine, telegramNickOf } from "@/features/contact-collect/view-lines";
import { detectContactType } from "@/shared/services/contact-item";
import { applyVoiceForm, type VoiceReply } from "@/features/contact-collect/apply-voice-form";
import {
  draftLineKind,
  mergeContactDraft,
  patchFromContactDraft,
  patchFromScan,
  patchHasContent,
  type ContactDraftPatch,
} from "@/features/contact-collect/merge-contact-draft";
import type { ContactReading } from "@/features/contact-collect/parse-contact";
import { addVoiceWords, VOICE_WORD_LIMIT } from "@/features/contact-collect/voice-dialog";
import { scanTextNeedsEnglish, type ScannedContact } from "@/features/contact-collect/scan-qr";
import type { ContactFileRef, ContactLink, ContactSource, ExternalContact, HeaderField, LineFlag } from "@/features/contact-collect/types";

const ROW = "grid grid-cols-[86px_minmax(0,1fr)] gap-x-[14px]";
const SECTION = `${ROW} items-start border-b border-[var(--rule)] py-[18px]`;
const COMPACT = `${ROW} items-center border-b border-[var(--rule)] py-[10px]`;
const FIELD =
  "min-w-0 w-full border-0 bg-transparent py-1 t-body outline-none placeholder:text-[var(--placeholder)]";

/** New contact stays one line until wrap, then grows to two. Edit grows to the whole text. */
function fitNoteField(node: HTMLTextAreaElement, limited: boolean) {
  node.style.height = "0px";
  const styles = getComputedStyle(node);
  const line = Number.parseFloat(styles.lineHeight) || 22;
  const pad =
    (Number.parseFloat(styles.paddingTop) || 0) + (Number.parseFloat(styles.paddingBottom) || 0);
  const max = line * 2 + pad;
  const next = limited ? Math.min(node.scrollHeight, max) : node.scrollHeight;
  node.style.height = `${next}px`;
  node.style.overflowY = limited && node.scrollHeight > max + 1 ? "auto" : "hidden";
}
const GHOST_CREATE =
  "press flex min-h-11 flex-1 items-center justify-center gap-2 border-0 bg-white t-caps text-[var(--ink)] shadow-[0_10px_22px_rgba(20,20,20,0.14)] [-webkit-tap-highlight-color:transparent]";
const SAVE_BAND =
  "flex h-full min-h-11 items-center justify-center border-0 bg-transparent p-0 t-band uppercase disabled:text-[var(--grey)] [-webkit-tap-highlight-color:transparent]";
type Line = { id: string; value: string; flags: LineFlag[]; marked: boolean };
type VoicePhase = "idle" | "recording" | "processing";
type VoiceRun = {
  released: boolean;
  dropped: boolean;
  recorder: MediaRecorder | null;
  stream: MediaStream | null;
  started: number;
};
type LinkDraft = { id: string; value: string; marked: boolean };

function linkDrafts(links: ContactLink[] | undefined): LinkDraft[] {
  const rows = (links ?? [])
    .filter((link) => link.value.trim())
    .map((link) => ({ id: crypto.randomUUID(), value: link.value, marked: false }));
  if (rows.length >= CONTACT_LINK_LIMIT) return rows;
  return [...rows, { id: crypto.randomUUID(), value: "", marked: false }];
}

function storedExtras(contact?: ExternalContact) {
  if (!contact) return false;
  return (
    contact.web.some((link) => link.value.trim()) ||
    contact.social.some((link) => link.value.trim()) ||
    contact.about.trim().length > 0 ||
    contact.files.length > 0
  );
}

function blank(): Line {
  return { id: crypto.randomUUID(), value: "", flags: [], marked: false };
}

function linesFrom(initial?: ExternalContact): Line[] {
  if (!initial || initial.lines.length === 0) return [blank()];
  return [
    ...initial.lines.map((line) => ({
      id: crypto.randomUUID(),
      value: polishContactLine(line.value) || line.value,
      flags: line.flags ? [...line.flags] : [],
      marked: false,
    })),
    blank(),
  ];
}

/** Stored values only. An empty row, focus, and opening More are not edits. */
function contactSnapshot(input: {
  name: string;
  position: string;
  company: string;
  headerField: HeaderField | null;
  about: string;
  lines: { value: string; flags: LineFlag[] }[];
  web: { value: string }[];
  social: { value: string }[];
  files: ContactFileRef[];
  photo: { dataUrl: string } | null;
  photoId: string | null;
  keptPhoto: string | null;
}): string {
  const position = input.position.trim();
  const company = input.company.trim();
  const headerField =
    input.headerField === "position" && position
      ? "position"
      : input.headerField === "company" && company
        ? "company"
        : null;
  const lines = input.lines.flatMap((line) => {
    const value = polishContactLine(line.value) || line.value.trim();
    if (!value) return [];
    const flags = isIntlPhone(value) ? (["wa", "tg"] as const).filter((flag) => line.flags.includes(flag)) : [];
    return [{ value, flags }];
  });
  const links = (rows: { value: string }[]) => rows.map((row) => row.value.trim()).filter(Boolean);
  const photo = input.photo
    ? `new:${input.photo.dataUrl}`
    : input.photoId
      ? `id:${input.photoId}`
      : input.keptPhoto
        ? `url:${input.keptPhoto}`
        : null;
  return JSON.stringify({
    name: input.name.trim(),
    position,
    company,
    headerField,
    about: input.about.trim(),
    lines,
    web: links(input.web),
    social: links(input.social),
    files: input.files.map((file) => ({ id: file.id, name: file.name, type: file.type })),
    photo,
  });
}

function detectContactPhone(value: string) {
  return detectContactType(value, "contact") === "phone";
}

/** What the empty contact row still asks for. A filled kind drops out and comes back when cleared. */
function contactPlaceholder(hasPhone: boolean, hasNick: boolean, hasEmail: boolean) {
  const parts: string[] = [];
  if (!hasPhone) parts.push("Phone");
  if (!hasNick) parts.push("@nick");
  if (!hasEmail) parts.push("email");
  if (hasPhone || hasNick || hasEmail) parts.push("link", "social");
  if (parts.length === 0) return "Link, social";
  parts[0] = parts[0].charAt(0).toUpperCase() + parts[0].slice(1);
  return parts.join(", ");
}

function LinkRows({
  rows,
  zone,
  placeholder,
  onChange,
}: {
  rows: LinkDraft[];
  zone: "web" | "social";
  placeholder: string;
  onChange: (rows: LinkDraft[]) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-[14px]">
      {rows.map((row, index) => (
        <input
          key={row.id}
          value={row.value}
          placeholder={row.value ? "" : placeholder}
          aria-label={placeholder}
          onChange={(event) => {
            const value = event.target.value;
            onChange(rows.map((item) => (item.id === row.id ? { ...item, value, marked: false } : item)));
          }}
          onBlur={() => {
            const text = row.value.trim();
            let next = rows.map((item) =>
              item.id === row.id
                ? {
                    ...item,
                    value: text,
                    marked: Boolean(text) && (entryLineIsRed(zone, text) || text.length > CONTACT_LINK_MAX),
                  }
                : item,
            );
            const filled = next.filter((item) => item.value.trim()).length;
            const last = next[next.length - 1];
            if (text && index === rows.length - 1 && filled < CONTACT_LINK_LIMIT && last?.value.trim()) {
              next = [...next, { id: crypto.randomUUID(), value: "", marked: false }];
            }
            onChange(next);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            event.currentTarget.blur();
          }}
          className={cn(FIELD, row.marked ? "text-[#E23B2F]" : "text-[var(--ink)]")}
        />
      ))}
    </div>
  );
}

function MoreRow({ open, hint, onToggle }: { open: boolean; hint: string; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      className="grid w-full grid-cols-[86px_minmax(0,1fr)] items-center gap-x-[14px] border-0 bg-transparent p-0 py-[18px] text-left"
      onClick={onToggle}
    >
      <span className="t-label">More</span>
      <span className="flex min-w-0 items-center gap-3">
        {open ? (
          <span className="min-w-0 flex-1" />
        ) : (
          <span className="t-body min-w-0 flex-1 text-[var(--placeholder)]">{hint}</span>
        )}
        <ChevronDown className={cn("size-4 shrink-0 text-[var(--ink)]", open && "rotate-180")} strokeWidth={1.5} aria-hidden />
      </span>
    </button>
  );
}

function keepEnter(event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
  if (event.key !== "Enter") return;
  event.preventDefault();
}

export function NewContactForm({
  suggestedEvent,
  initial,
  ownerId,
}: {
  suggestedEvent: string;
  initial?: ExternalContact;
  /** Confirmed account. New contact keeps one local draft under this id. */
  ownerId?: string;
}) {
  const router = useRouter();
  const editing = Boolean(initial);
  const storedNote = initial?.note ?? "";
  const storedAbout = initial?.about ?? "";
  const storedAboutText = joinAbout(storedNote, storedAbout);
  const lastLine = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const positionRef = useRef<HTMLTextAreaElement>(null);
  const aboutEdited = useRef(false);
  const [name, setName] = useState(clampNameLines(initial?.displayName ?? ""));
  const [position, setPosition] = useState(initial?.position ?? "");
  const [company, setCompany] = useState(initial?.company ?? "");
  const [headerField, setHeaderField] = useState<HeaderField | null>(initial?.headerField ?? null);
  const [note, setNote] = useState(editing ? storedAboutText : "");
  const keepExtras = useRef(storedExtras(initial));
  const [webLinks, setWebLinks] = useState<LinkDraft[]>(() => linkDrafts(initial?.web));
  const [socialLinks, setSocialLinks] = useState<LinkDraft[]>(() => linkDrafts(initial?.social));
  const [contactFiles, setContactFiles] = useState<ContactFileRef[]>(() => initial?.files ?? []);
  const [moreOpen, setMoreOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [lines, setLines] = useState<Line[]>(() => linesFrom(initial));
  const [photo, setPhoto] = useState<{ file: File; dataUrl: string } | null>(null);
  const [draftPhoto, setDraftPhoto] = useState<string | null>(null);
  const [keptPhoto, setKeptPhoto] = useState<string | null>(initial?.photoUrl ?? null);
  const [photoId, setPhotoId] = useState<string | null>(initial?.photoAttachmentId ?? null);
  const [source, setSource] = useState<ContactSource>(initial?.source ?? "manual");
  const [scanning, setScanning] = useState(false);
  const [canRead, setCanRead] = useState(false);
  const [reading, setReading] = useState(false);
  const [voicePhase, setVoicePhaseState] = useState<VoicePhase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [hearTick, setHearTick] = useState(0);
  const [armedDelete, setArmedDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const canReadRef = useRef(false);
  const readingRef = useRef(false);
  const voicePhaseRef = useRef<VoicePhase>("idle");
  const voiceRef = useRef<VoiceRun | null>(null);
  const stopVoiceRef = useRef<(() => void) | null>(null);
  const setVoicePhase = (phase: VoicePhase) => {
    voicePhaseRef.current = phase;
    setVoicePhaseState(phase);
  };
  readingRef.current = reading;
  const scrollRef = useRef<HTMLDivElement>(null);
  const photoTicket = useRef(0);
  const earlyOpenSeq = useRef(0);
  const earlyFocus = useRef<HTMLElement | null>(null);
  const heldDraft = useRef<string | null>(null);
  const navigationLock = useRef<"save" | "early" | null>(null);
  const draftPhotoPhase = useRef(storedDraftPhoto(null));
  const [early, setEarly] = useState<{ lineId: string; channel: EarlyChannel; openId: number } | null>(null);
  const busyRef = useRef(false);
  const uploadingRef = useRef(false);
  busyRef.current = busy;
  uploadingRef.current = uploading;
  const persistDraftRef = useRef(true);
  const [draftReady, setDraftReady] = useState(false);
  const draftRef = useRef({ name, position, company, note, lines });
  draftRef.current = { name, position, company, note, lines };
  const voiceWordsRef = useRef(0);
  const [voiceWords, setVoiceWords] = useState(0);
  const [voiceLimitToast, setVoiceLimitToast] = useState(0);
  const voiceLimited = voiceWords >= VOICE_WORD_LIMIT;
  const showVoiceLimit = () => setVoiceLimitToast((tick) => tick + 1);
  const draftRecord = useMemo<ContactDraftRecord>(() => {
    const linesKept = lines
      .filter((line) => line.value.trim())
      .map((line) => ({
        value: line.value,
        flags: line.flags.filter((flag): flag is "wa" | "tg" => flag === "wa" || flag === "tg"),
      }));
    return {
      name,
      position,
      company,
      headerField:
        headerField === "position" && position.trim()
          ? "position"
          : headerField === "company" && company.trim()
            ? "company"
            : null,
      note,
      lines: linesKept,
      photo: draftPhoto,
      source,
    };
  }, [name, position, company, headerField, note, lines, draftPhoto, source]);
  const draftRecordRef = useRef(draftRecord);
  draftRecordRef.current = draftRecord;
  useKeyboardLift(scrollRef);

  useEffect(() => {
    if (noteRef.current) fitNoteField(noteRef.current, !editing);
    if (positionRef.current) fitNoteField(positionRef.current, false);
  }, [note, position, editing]);

  const writeNote = (value: string) => {
    setNote(value);
    if (editing) aboutEdited.current = value.trim() !== storedAboutText.trim();
  };

  useEffect(() => {
    if (error !== "Try again" && error !== "Could not hear that.") return;
    const shown = error;
    const timer = window.setTimeout(() => {
      setError((current) => (current === shown ? null : current));
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [error, hearTick]);

  const openedContact = useRef<string | null>(
    initial
      ? contactSnapshot({
          name: clampNameLines(initial.displayName),
          position: initial.position,
          company: initial.company,
          headerField: initial.headerField,
          about: storedAboutText,
          lines: linesFrom(initial),
          web: linkDrafts(initial.web),
          social: linkDrafts(initial.social),
          files: initial.files,
          photo: null,
          photoId: initial.photoAttachmentId,
          keptPhoto: initial.photoUrl,
        })
      : null,
  );
  const contactEdited =
    openedContact.current !== null &&
    contactSnapshot({
      name,
      position,
      company,
      headerField,
      about: note,
      lines,
      web: webLinks,
      social: socialLinks,
      files: contactFiles,
      photo,
      photoId,
      keptPhoto,
    }) !== openedContact.current;
  const hasContact = lines.some((line) => line.value.trim().length > 0);
  const ready = hasContact && !busy && !reading && !uploading && (!editing || contactEdited);
  const headerTitle =
    headerField === "position" && position.trim()
      ? position.trim()
      : headerField === "company" && company.trim()
        ? company.trim()
        : "";

  const pickHeader = (field: "position" | "company") => {
    const value = field === "position" ? position.trim() : company.trim();
    if (!value) return;
    setHeaderField((current) => (current === field ? null : field));
  };

  useEffect(() => {
    canReadRef.current = canRead;
  }, [canRead]);

  useEffect(() => {
    if (editing || !ownerId) {
      setDraftReady(true);
      return;
    }
    const stored = readContactDraft(ownerId);
    if (stored) {
      setName(clampNameLines(stored.name));
      setPosition(stored.position);
      setCompany(stored.company);
      setHeaderField(stored.headerField);
      setNote(stored.note);
      setSource(stored.source);
      setLines(
        stored.lines.length === 0
          ? [blank()]
          : [
              ...stored.lines.map((line) => ({
                id: crypto.randomUUID(),
                value: line.value,
                flags: line.flags,
                marked: false,
              })),
              blank(),
            ],
      );
      const file = stored.photo ? photoFileFromDraft(stored.photo) : null;
      if (stored.photo && file) {
        setPhoto({ file, dataUrl: stored.photo });
        setKeptPhoto(stored.photo);
        setDraftPhoto(stored.photo);
        draftPhotoPhase.current = storedDraftPhoto(stored.photo, photoTicket.current);
      }
    }
    setDraftReady(true);
  }, [editing, ownerId]);

  useEffect(() => {
    if (!draftReady || editing || !ownerId) return;
    const flush = () => {
      if (!persistDraftRef.current) return;
      const record = draftRecordRef.current;
      if (contactDraftIsEmpty(record)) {
        heldDraft.current = null;
        clearContactDraft(ownerId);
        return;
      }
      if (sameStoredDraft(heldDraft.current, record)) return;
      heldDraft.current = null;
      writeContactDraft(ownerId, record);
    };
    flush();
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [draftReady, editing, ownerId, draftRecord]);

  useEffect(() => {
    const close = () => {
      if (navigationLock.current === "early") navigationLock.current = null;
      setEarly(null);
    };
    window.addEventListener("pageshow", close);
    return () => window.removeEventListener("pageshow", close);
  }, []);

  const seenOwner = useRef(ownerId);
  useEffect(() => {
    if (seenOwner.current === ownerId) return;
    seenOwner.current = ownerId;
    setEarly(null);
  }, [ownerId]);

  useEffect(() => {
    if (!early) return;
    if (!earlyLineAddress(lines, early.lineId, early.channel)) setEarly(null);
  }, [early, lines]);

  useEffect(() => {
    let gone = false;
    void fetch("/api/external-contacts/parse", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { available?: boolean } | null) => {
        if (!gone && body?.available === true) setCanRead(true);
      })
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, []);

  const updateLine = (id: string, value: string) => {
    setLines((current) => current.map((line) => (line.id === id ? { ...line, value, marked: false } : line)));
  };

  const commitLine = (id: string, raw: string, andNext: boolean) => {
    const polished = polishContactLine(raw);
    setLines((current) => {
      const next = current.map((line) => (line.id === id ? { ...line, value: polished, marked: false } : line));
      if (!andNext || !polished) return next;
      const index = next.findIndex((line) => line.id === id);
      if (index === next.length - 1) return [...next, blank()];
      return next;
    });
    if (andNext && polished) window.setTimeout(() => lastLine.current?.focus(), 0);
  };

  const applyPatch = (patch: ContactDraftPatch) => {
    const current = draftRef.current;
    const merged = mergeContactDraft(
      {
        displayName: current.name,
        position: current.position,
        company: current.company,
        note: current.note,
        lines: current.lines
          .filter((line) => line.value.trim())
          .map((line) => ({ id: line.id, value: line.value, flags: line.flags })),
      },
      patch,
    );
    const displayName = clampNameLines(merged.displayName);
    setName(displayName);
    setPosition(merged.position);
    setCompany(merged.company);
    writeNote(merged.note);
    setLines([...merged.lines.map((line) => ({ ...line, marked: false })), blank()]);
    draftRef.current = {
      name: displayName,
      position: merged.position,
      company: merged.company,
      note: merged.note,
      lines: [...merged.lines.map((line) => ({ ...line, marked: false })), blank()],
    };
  };

  const applyScan = (found: ScannedContact) => {
    if (!initial) setSource("scan");
    const foreign = [found.name, found.position, found.company, found.note].some(
      (value) => Boolean(value && scanTextNeedsEnglish(value)),
    );
    if (!foreign || !canReadRef.current) {
      applyPatch(patchFromScan(found));
      return;
    }
    applyPatch(
      patchFromScan({
        ...found,
        name: found.name && scanTextNeedsEnglish(found.name) ? "" : found.name,
        position: found.position && scanTextNeedsEnglish(found.position) ? "" : found.position,
        company: found.company && scanTextNeedsEnglish(found.company) ? "" : found.company,
        note: found.note && scanTextNeedsEnglish(found.note) ? "" : found.note,
      }),
    );
    void translateScan(found);
  };

  const translateScan = async (found: ScannedContact) => {
    const text = [
      found.name ? `Name: ${found.name}` : "",
      found.position ? `Position: ${found.position}` : "",
      found.company ? `Company: ${found.company}` : "",
      found.note ? `Note: ${found.note}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    setReading(true);
    setError(null);
    try {
      const response = await fetch("/api/external-contacts/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const payload = (await response.json().catch(() => null)) as { draft?: ContactReading } | null;
      if (!response.ok || !payload?.draft) {
        applyPatch(patchFromScan(found));
        return;
      }
      const patch = patchFromContactDraft(payload.draft);
      applyPatch({
        fills: {
          displayName: patch.fills?.displayName,
          position: patch.fills?.position,
          company: patch.fills?.company,
          note: patch.fills?.note,
        },
      });
    } catch {
      applyPatch(patchFromScan(found));
    } finally {
      setReading(false);
    }
  };

  const showFleeting = (message: string) => {
    setError(message);
    if (message === "Try again" || message === "Could not hear that.") setHearTick((tick) => tick + 1);
  };

  const missHeard = () => {
    showFleeting("Try again");
  };

  const filledLines = () =>
    draftRef.current.lines
      .filter((line) => line.value.trim())
      .map((line) => ({
        id: line.id,
        value: line.value,
        flags: line.flags.filter((flag): flag is "wa" | "tg" => flag === "wa" || flag === "tg"),
      }));

  const applyDraft = (draft: ContactReading) => {
    const patch = patchFromContactDraft(draft);
    if (!patchHasContent(patch)) return;
    setError(null);
    if (!initial) setSource("photo");
    applyPatch(patch);
  };

  const applyVoice = (reply: VoiceReply, nameHeard = true) => {
    const current = draftRef.current;
    const { state, changed } = applyVoiceForm(
      {
        displayName: current.name,
        position: current.position,
        company: current.company,
        note: current.note,
        lines: filledLines(),
      },
      reply,
      { nameHeard },
    );
    if (!changed) return false;
    const displayName = clampNameLines(state.displayName);
    setName(displayName);
    setPosition(state.position);
    setCompany(state.company);
    writeNote(state.note);
    const lines = [...state.lines.map((line) => ({ ...line, marked: false })), blank()];
    setLines(lines);
    draftRef.current = {
      name: displayName,
      position: state.position,
      company: state.company,
      note: state.note,
      lines,
    };
    setError(null);
    if (!initial) setSource("voice");
    return true;
  };

  const readFile = async (field: "image" | "audio", file: Blob, filename: string) => {
    setReading(true);
    setError(null);
    try {
      const body = new FormData();
      body.set(field, file, filename);
      if (field === "audio") {
        const current = draftRef.current;
        const voiceKinds = new Set(["phone", "email", "telegram", "whatsapp", "instagram", "link", "other"]);
        body.set(
          "form",
          JSON.stringify({
            displayName: current.name,
            position: current.position,
            company: current.company,
            note: current.note,
            lines: filledLines().map((line) => {
              const kind = draftLineKind(line.value);
              return {
                lineId: line.id,
                kind: voiceKinds.has(kind) ? kind : "other",
                value: line.value,
                flags: line.flags,
              };
            }),
          }),
        );
      }
      const response = await fetch("/api/external-contacts/parse", { method: "POST", body });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        draft?: ContactReading;
        voice?: VoiceReply;
        words?: number;
        nameHeard?: boolean;
      } | null;
      if (!response.ok || !payload) {
        showFleeting(payload?.error || "Could not read that.");
        return;
      }
      if (field === "audio") {
        if (!payload.voice) {
          showFleeting(payload.error || "Could not read that.");
          return;
        }
        if (!applyVoice(payload.voice, payload.nameHeard !== false)) missHeard();
        if (typeof payload.words === "number") {
          const next = addVoiceWords(voiceWordsRef.current, payload.words);
          voiceWordsRef.current = next.total;
          setVoiceWords(next.total);
          if (next.reached) showVoiceLimit();
        }
        return;
      }
      if (!payload.draft) {
        setError(payload.error || "Could not read that.");
        return;
      }
      applyDraft(payload.draft);
    } catch {
      setError("Could not read that.");
    } finally {
      setReading(false);
      if (field === "audio") setVoicePhase("idle");
    }
  };

  const beginVoice = (event: PointerEvent<HTMLButtonElement>) => {
    if (!canReadRef.current) return;
    if (voiceWordsRef.current >= VOICE_WORD_LIMIT) {
      event.preventDefault();
      showVoiceLimit();
      return;
    }
    if (readingRef.current || voicePhaseRef.current !== "idle") {
      event.preventDefault();
      return;
    }
    event.preventDefault();
    const session: VoiceRun = {
      released: false,
      dropped: false,
      recorder: null,
      stream: null,
      started: 0,
    };
    voiceRef.current = session;
    let done = false;
    const stop = () => {
      if (done) return;
      done = true;
      if (stopVoiceRef.current === stop) stopVoiceRef.current = null;
      session.released = true;
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      const recorder = session.recorder;
      if (!recorder) return;
      if (recorder.state !== "inactive") recorder.stop();
    };
    stopVoiceRef.current = stop;
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    void (async () => {
      let stream: MediaStream | null = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (session.released || session.dropped || voiceRef.current !== session) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        const mime = MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : MediaRecorder.isTypeSupported("audio/mp4")
            ? "audio/mp4"
            : "";
        const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
        const chunks: Blob[] = [];
        recorder.ondataavailable = (item) => {
          if (item.data.size) chunks.push(item.data);
        };
        recorder.onstop = () => {
          stream?.getTracks().forEach((track) => track.stop());
          if (session.dropped) {
            setVoicePhase("idle");
            return;
          }
          const held = Date.now() - session.started;
          if (held < 280 || chunks.length === 0) {
            setVoicePhase("idle");
            lastLine.current?.focus();
            return;
          }
          setVoicePhase("processing");
          const type = recorder.mimeType || mime || "audio/webm";
          const extension = type.includes("mp4") ? "mp4" : "webm";
          void readFile("audio", new Blob(chunks, { type }), `recording.${extension}`);
        };
        session.recorder = recorder;
        session.stream = stream;
        session.started = Date.now();
        recorder.start();
        if (session.released || session.dropped || voiceRef.current !== session) {
          if (recorder.state !== "inactive") recorder.stop();
          return;
        }
        setVoicePhase("recording");
      } catch {
        stream?.getTracks().forEach((track) => track.stop());
        if (session.dropped) return;
        setVoicePhase("idle");
        setError("Microphone is unavailable.");
      }
    })();
  };

  useEffect(() => {
    return () => {
      const session = voiceRef.current;
      if (session) session.dropped = true;
      stopVoiceRef.current?.();
      session?.stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const toggleFlag = (id: string, flag: LineFlag, node: HTMLButtonElement) => {
    const line = lines.find((item) => item.id === id);
    const turningOn = Boolean(line && !line.flags.includes(flag));
    setLines((current) =>
      current.map((item) => {
        if (item.id !== id) return item;
        const flags = item.flags.includes(flag) ? item.flags.filter((entry) => entry !== flag) : [...item.flags, flag];
        return { ...item, flags };
      }),
    );
    if (!turningOn || editing || !ownerId) return;
    if (readingRef.current || voicePhaseRef.current !== "idle" || scanning) return;
    if (earlySwapBlocked({ busy: busyRef.current, uploading: uploadingRef.current, navigating: navigationLock.current !== null })) {
      return;
    }
    const channel: EarlyChannel = flag === "wa" ? "whatsapp" : "telegram";
    if (!earlyLineAddress(lines, id, channel)) return;
    earlyFocus.current = node;
    earlyOpenSeq.current += 1;
    setEarly({ lineId: id, channel, openId: earlyOpenSeq.current });
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    const displayName = name.trim();
    if (busy || uploading) return;
    if (!lines.some((line) => line.value.trim())) return;
    if (editing && !contactEdited) return;
    const formHasExtras =
      webLinks.some((row) => row.value.trim()) ||
      socialLinks.some((row) => row.value.trim()) ||
      contactFiles.length > 0;
    const written = aboutSave({
      editing,
      changed: aboutEdited.current,
      text: note,
      storedNote,
    });
    if (!written.ok) {
      setError(written.error);
      return;
    }
    const sendSections = editing && (keepExtras.current || formHasExtras);
    const markLinks = (rows: LinkDraft[], zone: "web" | "social") =>
      rows.map((row) => {
        const text = row.value.trim();
        return {
          ...row,
          value: text,
          marked: Boolean(text) && (entryLineIsRed(zone, text) || text.length > CONTACT_LINK_MAX),
        };
      });
    const nextWeb = markLinks(webLinks, "web");
    const nextSocial = markLinks(socialLinks, "social");
    if (sendSections && (nextWeb.some((row) => row.marked) || nextSocial.some((row) => row.marked))) {
      setWebLinks(nextWeb);
      setSocialLinks(nextSocial);
      setError("One link is not valid.");
      return;
    }
    const filled = lines.map((line) => ({ ...line, value: line.value.trim() })).filter((line) => line.value);
    const refused = filled.some((line) => externalLineIsRed(line.value));
    setLines((current) =>
      current.map((line) => ({
        ...line,
        marked: Boolean(line.value.trim()) && externalLineIsRed(line.value),
      })),
    );
    if (refused) {
      setError("One contact line is not valid.");
      return;
    }
    setError(null);
    navigationLock.current = "save";
    setBusy(true);
    try {
      let photoAttachmentId = photoId;
      if (photo && !photoId) {
        const readyPhoto = await uploadAttachment({ file: photo.file, kind: "card-photo" });
        photoAttachmentId = readyPhoto.attachmentId;
        setPhotoId(readyPhoto.attachmentId);
      }
      const response = await fetch(initial ? `/api/external-contacts/${initial.id}` : "/api/external-contacts", {
        method: initial ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName,
          position,
          company,
          headerField:
            headerField === "position" && position.trim()
              ? "position"
              : headerField === "company" && company.trim()
                ? "company"
                : null,
          note: written.note,
          eventTag: editing ? (initial?.eventTag ?? "") : suggestedEvent,
          source: initial?.source ?? source,
          photoAttachmentId,
          ...(written.about !== undefined ? { about: written.about } : {}),
          ...(sendSections
            ? {
                web: nextWeb.filter((row) => row.value).map((row) => ({ value: row.value, type: "" })),
                social: nextSocial.filter((row) => row.value).map((row) => ({ value: row.value, type: "" })),
                files: contactFiles,
              }
            : {}),
          lines: filled.map((line) => {
            const value = polishContactLine(line.value) || line.value.trim();
            const flags = isIntlPhone(value) ? line.flags : [];
            return flags.length > 0 ? { value, flags } : { value };
          }),
        }),
      });
      const saved = (await response.json().catch(() => null)) as {
        error?: string;
        contact?: { id?: string };
      } | null;
      if (!response.ok) {
        setError(saved?.error || "Could not save the contact.");
        navigationLock.current = null;
        setBusy(false);
        return;
      }
      if (!initial && ownerId) {
        persistDraftRef.current = false;
        heldDraft.current = null;
        clearContactDraft(ownerId);
      }
      const createdId = typeof saved?.contact?.id === "string" ? saved.contact.id : "";
      router.replace(
        initial
          ? `/network/x/${initial.id}`
          : createdId
            ? `/network/x/${createdId}/push?new=1`
            : `/network?added=${encodeURIComponent(displayName)}`,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save the contact.");
      navigationLock.current = null;
      setBusy(false);
    }
  };

  const formDirty =
    Boolean(name.trim() || position.trim() || company.trim() || note.trim() || photo || draftPhoto || keptPhoto) ||
    lines.some((line) => line.value.trim());

  const resetForm = () => {
    photoTicket.current += 1;
    draftPhotoPhase.current = clearDraftPhoto();
    heldDraft.current = null;
    setEarly(null);
    draftRecordRef.current = {
      name: "",
      position: "",
      company: "",
      headerField: null,
      note: "",
      lines: [],
      photo: null,
      source: "manual",
    };
    setName("");
    setPosition("");
    setCompany("");
    setHeaderField(null);
    setNote("");
    setLines([blank()]);
    setSource("manual");
    setPhoto(null);
    setKeptPhoto(null);
    setPhotoId(null);
    setDraftPhoto(null);
    setError(null);
    voiceWordsRef.current = 0;
    setVoiceWords(0);
    if (ownerId) clearContactDraft(ownerId);
  };

  const removeContact = async () => {
    if (!initial || busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/external-contacts/${initial.id}`, { method: "DELETE" });
      if (!response.ok) {
        setError("Could not delete the contact.");
        setBusy(false);
        setArmedDelete(false);
        return;
      }
      forgetAnswerRow("connections", initial.id);
      router.replace("/network");
    } catch {
      setError("Could not delete the contact.");
      setBusy(false);
      setArmedDelete(false);
    }
  };

  const sectionClass = SECTION;
  const hasPhone = lines.some((line) => isIntlPhone(line.value) || detectContactPhone(line.value));
  const hasNick = lines.some((line) => {
    if (detectContactType(line.value, "contact") !== "telegram") return false;
    return Boolean(telegramNickOf(line.value));
  });
  const hasEmail = lines.some((line) => detectContactType(line.value, "contact") === "email");
  const contactHint = contactPlaceholder(hasPhone, hasNick, hasEmail);
  const positionHint = editing ? "What you do" : "Role";
  const choosePhoto = (dataUrl: string | null, file?: File) => {
    setPhoto(dataUrl && file ? { file, dataUrl } : null);
    setKeptPhoto(dataUrl ? keptPhoto : null);
    setPhotoId(null);
    if (editing || !ownerId) return;
    const ticket = ++photoTicket.current;
    if (!dataUrl || !file) {
      draftPhotoPhase.current = clearDraftPhoto();
      const cleared = { ...draftRecordRef.current, photo: null };
      draftRecordRef.current = cleared;
      setDraftPhoto(null);
      return;
    }
    draftPhotoPhase.current = pickDraftPhoto(ticket);
    void prepareCardPhotoForStorage(file)
      .then((stored) => {
        const next = settleDraftPhoto(draftPhotoPhase.current, ticket, stored);
        draftPhotoPhase.current = next;
        if (next.status !== "ready") return;
        const record = { ...draftRecordRef.current, photo: next.photo };
        draftRecordRef.current = record;
        setDraftPhoto(next.photo);
        if (!persistDraftRef.current) return;
        writeContactDraft(ownerId, record);
      })
      .catch(() => {
        draftPhotoPhase.current = settleDraftPhoto(draftPhotoPhase.current, ticket, null);
      });
  };
  const pickContactPhoto = () => openNativePhotoPicker(choosePhoto);
  const pickFile = () => {
    if (!initial || uploading || contactFiles.length >= CONTACT_FILE_LIMIT) return;
    openContactAttachmentPicker((_dataUrl, file) => {
      if (!file) return;
      const kind = detectAttachmentType(file);
      setUploading(true);
      setError(null);
      void uploadAttachment({ file, kind, contactId: initial.id })
        .then((readyFile) => {
          setContactFiles((current) => {
            if (current.some((item) => item.id === readyFile.attachmentId) || current.length >= CONTACT_FILE_LIMIT) {
              return current;
            }
            return [...current, { id: readyFile.attachmentId, name: file.name, type: kind }];
          });
        })
        .catch((caught) => {
          setError(caught instanceof Error ? caught.message : "Could not store the file");
        })
        .finally(() => setUploading(false));
    });
  };
  const extraSections = [
    {
      id: "web",
      number: "05",
      title: "Web",
      filled: webLinks.some((row) => row.value.trim()),
      body: <LinkRows rows={webLinks} zone="web" placeholder="Website" onChange={setWebLinks} />,
    },
    {
      id: "social",
      number: "06",
      title: "Social",
      filled: socialLinks.some((row) => row.value.trim()),
      body: (
        <LinkRows rows={socialLinks} zone="social" placeholder="Link — Instagram, LinkedIn, etc." onChange={setSocialLinks} />
      ),
    },
    {
      id: "files",
      number: "07",
      title: "Files",
      filled: contactFiles.length > 0,
      body: (
        <div className="flex min-w-0 flex-col gap-[14px]">
          {contactFiles.map((file) => (
            <div key={file.id} className="flex min-w-0 items-center gap-2">
              <FileText className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
              <span className="min-w-0 flex-1 truncate t-body text-[var(--ink)]">{file.name}</span>
              <button
                type="button"
                aria-label={`Remove ${file.name}`}
                className="border-0 bg-transparent p-0 text-[var(--ink)]"
                onClick={() => setContactFiles((current) => current.filter((item) => item.id !== file.id))}
              >
                <X className="size-4" strokeWidth={1.5} aria-hidden />
              </button>
            </div>
          ))}
          {contactFiles.length < CONTACT_FILE_LIMIT ? (
            <button
              type="button"
              className="flex items-center gap-2 border-0 bg-transparent p-0 text-left disabled:text-[var(--grey)]"
              onClick={pickFile}
              disabled={uploading}
            >
              <span className="relative size-5 shrink-0">
                <MarkPlus size={23} className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2" />
              </span>
              <span className="t-body text-[var(--placeholder)]">{uploading ? "Uploading" : "Add file"}</span>
            </button>
          ) : null}
        </div>
      ),
    },
  ];
  const filledExtras = extraSections.filter((section) => section.filled);
  const emptyExtras = extraSections.filter((section) => !section.filled);
  const extraSection = (section: (typeof extraSections)[number]) => (
    <section key={section.id} className={sectionClass}>
      <div className="min-w-0">
        <SectionNumber value={section.number} />
        <span className="mt-[6px] block t-label text-[var(--grey)]">{section.title}</span>
      </div>
      {section.body}
    </section>
  );

  const photoName = (
    <ContactIdentityRow
      name={name}
      onNameChange={setName}
      photoUrl={photo?.dataUrl || draftPhoto || keptPhoto}
      onPhoto={pickContactPhoto}
      headerTitle={headerTitle}
      editing={editing}
    />
  );

  const contactLines = (
    <div className="flex min-w-0 flex-col gap-[14px]">
      {lines.map((line, index) => (
        <div key={line.id} className="flex min-w-0 flex-col gap-2">
          <input
            ref={index === lines.length - 1 ? lastLine : undefined}
            value={line.value}
            onChange={(event) => {
              const next = event.target.value;
              if (next.includes(",")) {
                const [head, ...tail] = next.split(",");
                const rest = tail.join(",").trim();
                commitLine(line.id, head ?? "", true);
                if (rest) {
                  window.setTimeout(() => {
                    setLines((current) => {
                      const last = current[current.length - 1];
                      if (!last || last.value.trim()) return current;
                      return current.map((row) => (row.id === last.id ? { ...row, value: rest } : row));
                    });
                  }, 0);
                }
                return;
              }
              updateLine(line.id, next);
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              if (!line.value.trim()) return;
              commitLine(line.id, line.value, true);
            }}
            placeholder={line.value ? "" : contactHint}
            aria-label="Contact"
            onBlur={() => {
              if (!line.value.trim()) return;
              commitLine(line.id, line.value, index === lines.length - 1);
            }}
            className={cn(FIELD, "flex-1", line.marked ? "text-[#E23B2F]" : "text-[var(--ink)]")}
          />
          {isIntlPhone(line.value) ? (
            <div className="flex flex-wrap gap-2">
              <FlagButton on={line.flags.includes("wa")} onPress={(node) => toggleFlag(line.id, "wa", node)}>
                WhatsApp
              </FlagButton>
              <FlagButton on={line.flags.includes("tg")} onPress={(node) => toggleFlag(line.id, "tg", node)}>
                Telegram
              </FlagButton>
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );

  const fields = (
    <>
      {photoName}
      <section className={sectionClass}>
        <div className="min-w-0">
          <SectionNumber value="01" />
          <span className="mt-[6px] block t-label text-[var(--grey)]">Contacts</span>
        </div>
        {contactLines}
      </section>
      <section className={sectionClass}>
        <div className="min-w-0">
          <SectionNumber value="02" />
          <button
            type="button"
            className="mt-[6px] block w-full bg-transparent p-0 text-left t-label text-[var(--grey)]"
            onClick={() => pickHeader("position")}
          >
            <span className="relative inline-block max-w-full">
              Position
              {position.trim() ? <PromoteArrow /> : null}
            </span>
          </button>
        </div>
        <textarea
          ref={positionRef}
          value={position}
          rows={1}
          onChange={(event) => {
            const next = event.target.value;
            setPosition(next);
            if (!next.trim() && headerField === "position") setHeaderField(null);
          }}
          onKeyDown={keepEnter}
          placeholder={positionHint}
          aria-label="Position"
          className={cn(FIELD, "resize-none whitespace-pre-wrap text-[var(--ink)]")}
        />
      </section>
      <section className={sectionClass}>
        <div className="min-w-0">
          <SectionNumber value="03" />
          <button
            type="button"
            className="mt-[6px] block w-full bg-transparent p-0 text-left t-label text-[var(--grey)]"
            onClick={() => pickHeader("company")}
          >
            <span className="relative inline-block max-w-full">
              Company
              {company.trim() ? <PromoteArrow /> : null}
            </span>
          </button>
        </div>
        <input
          value={company}
          onChange={(event) => {
            const next = event.target.value;
            setCompany(next);
            if (!next.trim() && headerField === "company") setHeaderField(null);
          }}
          onKeyDown={keepEnter}
          placeholder="Company or brand name"
          aria-label="Company"
          className={cn(FIELD, "text-[var(--ink)]")}
        />
      </section>
      {editing ? (
        <section className={sectionClass}>
          <div className="min-w-0">
            <SectionNumber value="04" />
            <span className="mt-[6px] block t-label text-[var(--grey)]">About</span>
          </div>
          <textarea
            ref={noteRef}
            value={note}
            onChange={(event) => writeNote(event.target.value)}
            rows={1}
            placeholder="Event name, short text"
            aria-label="About"
            className={cn(FIELD, "resize-none whitespace-pre-wrap text-[var(--ink)]")}
          />
        </section>
      ) : (
        <section className={COMPACT}>
          <span className="t-label text-[var(--grey)]">About</span>
          <textarea
            ref={noteRef}
            value={note}
            onChange={(event) => writeNote(event.target.value)}
            rows={1}
            placeholder="Event name, short text"
            aria-label="About"
            className={cn(FIELD, "resize-none text-[var(--ink)]")}
          />
        </section>
      )}
      {editing ? (
        <>
          {filledExtras.map(extraSection)}
          {emptyExtras.length > 0 ? (
            <MoreRow
              open={moreOpen}
              hint={emptyExtras.map((section) => section.title).join(", ")}
              onToggle={() => setMoreOpen((current) => !current)}
            />
          ) : null}
          {moreOpen ? emptyExtras.map(extraSection) : null}
        </>
      ) : null}
      {editing ? null : (
        <div className="mt-[18px] flex gap-3">
          <button type="button" className={GHOST_CREATE} onClick={() => setScanning(true)}>
            <Scan className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
            Scan
          </button>
          <button
            type="button"
            className={cn(GHOST_CREATE, voicePhase === "recording" && "bg-sky", voiceLimited && "text-[var(--grey)]")}
            aria-pressed={voicePhase === "recording"}
            aria-disabled={voiceLimited}
            onPointerDown={beginVoice}
            onClick={() => {
              if (voiceLimited) return;
              if (!canRead) lastLine.current?.focus();
            }}
            onContextMenu={(event) => event.preventDefault()}
          >
            {voicePhase === "recording" ? (
              <VoiceWave />
            ) : voicePhase === "processing" ? (
              <VoiceSpin />
            ) : (
              <>
                <Mic className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
                Voice
              </>
            )}
          </button>
        </div>
      )}
      {voiceLimitToast > 0 ? (
        <SkyToast
          key={voiceLimitToast}
          text="Voice limit reached. Please type the rest."
          onDone={() => setVoiceLimitToast(0)}
        />
      ) : null}
      {error ? (
        <p className={cn("mt-3 text-[#E23B2F]", error === "Try again" ? "t-caps" : "t-meta")}>{error}</p>
      ) : null}
    </>
  );

  const leaveEarly = (href: string): { ok: true } | { ok: false; error: string } => {
    if (!early || !ownerId) return { ok: false, error: "Could not prepare the link." };
    const address = earlyLineAddress(lines, early.lineId, early.channel);
    const link = address && earlyLinkMatches(early.channel, address, href) ? href : null;
    const decision = planEarlyLeave({
      href: link,
      busy: busyRef.current,
      uploading: uploadingRef.current,
      navigating: navigationLock.current !== null,
      photo: draftPhotoPhase.current,
      commit: (photo) => {
        const saving = { ...draftRecordRef.current, photo };
        draftRecordRef.current = saving;
        return commitContactDraft(ownerId, saving);
      },
    });
    if (!decision.leave) return { ok: false, error: decision.error };
    navigationLock.current = "early";
    heldDraft.current = decision.payload;
    setEarly(null);
    window.location.assign(decision.href);
    return { ok: true };
  };

  if (editing) {
    return (
      <main className="compass-main flex h-dvh flex-col overflow-hidden bg-white text-[var(--ink)]">
        <form
          onSubmit={(event) => void save(event)}
          className="card-scroll-spring flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div
            ref={scrollRef}
            className="compass-card-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-[var(--gutter)]"
          >
            <div className="pb-[max(24px,env(safe-area-inset-bottom))]">
              <ScreenHeader title="Edit" fallbackHref={`/network/x/${initial!.id}`} />
              {fields}
            </div>
          </div>
          <TabBand
            label="Edit"
            left={
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (!armedDelete) {
                    setArmedDelete(true);
                    return;
                  }
                  void removeContact();
                }}
                className={SAVE_BAND}
              >
                {armedDelete ? "Delete?" : "Delete"}
              </button>
            }
            right={
              <button type="submit" disabled={!ready} className={SAVE_BAND}>
                Save
              </button>
            }
          />
        </form>
      </main>
    );
  }

  return (
    <main className="compass-main flex h-dvh flex-col overflow-hidden bg-white text-[var(--ink)]">
      <form onSubmit={(event) => void save(event)} className="flex min-h-0 flex-1 flex-col">
        <ScreenHeader title="New contact" fallbackHref="/network" />
        <div
          ref={scrollRef}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-[var(--gutter)]"
        >
          <div className="min-h-[calc(100%+1px)] pb-6">{fields}</div>
        </div>
        <TabBand
          label="New contact"
          left={
            <button type="button" disabled={!formDirty} onClick={resetForm} className={SAVE_BAND}>
              Reset
            </button>
          }
          right={
            <button type="submit" disabled={!ready} className={SAVE_BAND}>
              Save
            </button>
          }
        />
      </form>
      {ownerId ? (
        <EarlySwapSheet
          open={early !== null}
          ownerId={ownerId}
          lineId={early?.lineId ?? ""}
          lineValue={early ? (lines.find((line) => line.id === early.lineId)?.value ?? "") : ""}
          channel={early?.channel ?? "whatsapp"}
          openId={early?.openId ?? 0}
          returnFocus={earlyFocus}
          onClose={() => setEarly(null)}
          onLeave={leaveEarly}
        />
      ) : null}
      {scanning ? (
        <QrScanner
          onClose={() => setScanning(false)}
          onScan={(found) => {
            applyScan(found);
            setScanning(false);
          }}
          onCapture={
            canRead
              ? (blob) => {
                  setScanning(false);
                  void readFile("image", blob, "scan.jpg");
                }
              : undefined
          }
        />
      ) : null}
    </main>
  );
}

function VoiceWave() {
  const heights = [4, 7, 10, 6, 13, 9, 17, 13, 21, 25, 18, 12, 17, 9, 12, 7, 9, 6, 4];
  return (
    <svg
      viewBox="0 0 100 29"
      preserveAspectRatio="none"
      aria-hidden
      className="voice-dense-wave h-[29px] w-2/3 text-[var(--ink)]"
    >
      <style>
        {`@media (prefers-reduced-motion: reduce) { .voice-dense-wave line { animation: none !important; } }`}
      </style>
      {heights.map((height, index) => {
        const x = 1 + (index / (heights.length - 1)) * 98;
        return (
          <line
            key={x}
            x1={x}
            x2={x}
            y1={14.5 - height / 2}
            y2={14.5 + height / 2}
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            className="motion-reduce:[animation:none]"
            style={{
              transformBox: "fill-box",
              transformOrigin: "center",
              animation: "voice-wave 1s ease-in-out infinite",
              animationDelay: `${index * 0.08}s`,
            }}
          />
        );
      })}
    </svg>
  );
}

function VoiceSpin() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 22 22"
      aria-hidden
      className="shrink-0 animate-spin text-[var(--ink)] motion-reduce:animate-none"
    >
      <circle cx="11" cy="11" r="8.5" fill="none" stroke="currentColor" strokeWidth="1.4" opacity="0.18" />
      <path
        d="M11 2.5a8.5 8.5 0 0 1 8.5 8.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

function FlagButton({
  on,
  onPress,
  children,
}: {
  on: boolean;
  onPress: (node: HTMLButtonElement) => void;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={(event) => onPress(event.currentTarget)}
      className={cn(
        "press min-h-8 border-0 px-3 py-1.5 t-label text-[var(--ink)] [-webkit-tap-highlight-color:transparent]",
        on ? "bg-sky shadow-none" : "bg-white shadow-[0_2px_8px_rgba(17,17,17,0.16)]",
      )}
    >
      {children}
    </button>
  );
}

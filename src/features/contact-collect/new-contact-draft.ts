/** One unfinished New contact for this account, in this browser. No expiry. Save limits are not applied here. */

export type ContactDraftLine = { value: string; flags: Array<"wa" | "tg"> };

export type ContactDraftRecord = {
  name: string;
  position: string;
  company: string;
  headerField: "position" | "company" | null;
  note: string;
  lines: ContactDraftLine[];
  photo: string | null;
  source: "manual" | "scan" | "voice" | "photo";
};

export function contactDraftKey(ownerId: string) {
  return `aded-new-contact:${ownerId}`;
}

export function contactDraftIsEmpty(draft: ContactDraftRecord) {
  return (
    !draft.name.trim() &&
    !draft.position.trim() &&
    !draft.company.trim() &&
    !draft.note.trim() &&
    draft.lines.every((line) => !line.value.trim()) &&
    !draft.photo
  );
}

function textOf(value: unknown) {
  return typeof value === "string" ? value : "";
}

function flagsOf(value: unknown): Array<"wa" | "tg"> {
  if (!Array.isArray(value)) return [];
  const flags: Array<"wa" | "tg"> = [];
  for (const item of value) {
    if ((item === "wa" || item === "tg") && !flags.includes(item)) flags.push(item);
  }
  return flags;
}

function linesOf(value: unknown): ContactDraftLine[] | null {
  if (!Array.isArray(value)) return null;
  const lines: ContactDraftLine[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") return null;
    const record = item as { value?: unknown; flags?: unknown };
    const text = textOf(record.value);
    if (!text.trim()) continue;
    lines.push({ value: text, flags: flagsOf(record.flags) });
  }
  return lines;
}

function photoOf(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || !value.startsWith("data:image/")) return null;
  return value;
}

/** A stored record, or null when the text is not a draft. */
export function parseContactDraft(raw: string): ContactDraftRecord | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const record = parsed as Partial<ContactDraftRecord>;
  const lines = linesOf(record.lines);
  if (!lines) return null;
  const source =
    record.source === "scan" || record.source === "voice" || record.source === "photo" || record.source === "manual"
      ? record.source
      : "manual";
  const position = textOf(record.position);
  const company = textOf(record.company);
  const headerField =
    record.headerField === "position" && position.trim()
      ? "position"
      : record.headerField === "company" && company.trim()
        ? "company"
        : null;
  return {
    name: textOf(record.name),
    position,
    company,
    headerField,
    note: textOf(record.note),
    lines,
    photo: photoOf(record.photo),
    source,
  };
}

function browserStorage(): Storage | null {
  try {
    const storage = globalThis.localStorage;
    return storage ?? null;
  } catch {
    return null;
  }
}

export function readContactDraft(ownerId: string): ContactDraftRecord | null {
  const storage = browserStorage();
  if (!storage || !ownerId) return null;
  const key = contactDraftKey(ownerId);
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const draft = parseContactDraft(raw);
    if (!draft) {
      storage.removeItem(key);
      return null;
    }
    return draft;
  } catch {
    return null;
  }
}

/** The exact text `commitContactDraft` stores. Null when the record is not a draft. */
export function contactDraftPayload(draft: ContactDraftRecord): string | null {
  const normalized = parseContactDraft(JSON.stringify(draft));
  if (!normalized) return null;
  return JSON.stringify(normalized);
}

/** True when this draft is still the verified copy. A later edit is not. */
export function sameStoredDraft(held: string | null, draft: ContactDraftRecord) {
  if (!held) return false;
  return contactDraftPayload(draft) === held;
}

type DraftStore = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

/**
 * Store the whole draft, including the photo, or leave storage untouched.
 * Unlike `writeContactDraft`, a full store that does not fit is a failure.
 */
export function commitContactDraft(
  ownerId: string,
  draft: ContactDraftRecord,
  store?: DraftStore | null,
): { ok: true; payload: string } | { ok: false } {
  const storage = store === undefined ? browserStorage() : store;
  if (!storage || !ownerId) return { ok: false };
  const payload = contactDraftPayload(draft);
  if (!payload) return { ok: false };
  const key = contactDraftKey(ownerId);
  try {
    storage.setItem(key, payload);
    if (storage.getItem(key) !== payload) return { ok: false };
  } catch {
    return { ok: false };
  }
  return { ok: true, payload };
}

export function writeContactDraft(ownerId: string, draft: ContactDraftRecord) {
  const storage = browserStorage();
  if (!storage || !ownerId) return;
  const key = contactDraftKey(ownerId);
  const stored = parseContactDraft(JSON.stringify(draft)) ?? draft;
  try {
    storage.setItem(key, JSON.stringify(stored));
  } catch {
    try {
      storage.setItem(key, JSON.stringify({ ...stored, photo: null }));
    } catch {
      // The form still holds the text. A full store stays on this page only.
    }
  }
}

export function clearContactDraft(ownerId: string) {
  const storage = browserStorage();
  if (!storage || !ownerId) return;
  try {
    storage.removeItem(contactDraftKey(ownerId));
  } catch {
    // The next empty form drops it again.
  }
}

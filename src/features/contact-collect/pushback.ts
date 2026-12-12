import { detectContactType } from "@/shared/services/contact-item";
import { messengerPhoneDigits, messengerUsername } from "@/shared/services/portfolio-catalog";
import type { ExternalLine, PushbackChannel } from "@/features/contact-collect/types";

export type PushTarget = {
  channel: PushbackChannel;
  label: "Email" | "WhatsApp" | "Telegram";
  /** What the row shows. */
  value: string;
  /** Email, WhatsApp digits, or a Telegram nick or +number. */
  address: string;
};

function emailAddress(value: string): string | null {
  const trimmed = value.trim();
  if (detectContactType(trimmed) !== "email") return null;
  return trimmed;
}

/** Messenger phone links require an explicit international number. */
function internationalPhoneDigits(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed.startsWith("+")) return null;
  if (detectContactType(trimmed, "contact") !== "phone") return null;
  return messengerPhoneDigits(trimmed);
}

function telegramNick(value: string): string | null {
  const trimmed = value.trim();
  if (detectContactType(trimmed, "contact") !== "telegram") return null;
  const direct = messengerUsername(trimmed);
  if (direct) return direct;
  const at = trimmed.match(/@([A-Za-z][A-Za-z0-9_]*)/);
  if (at?.[1] && messengerUsername(at[1])) return at[1];
  try {
    const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (host !== "t.me" && host !== "telegram.me") return null;
    const head = decodeURIComponent(url.pathname.split("/").filter(Boolean)[0] ?? "");
    if (head.startsWith("+")) return null;
    return messengerUsername(head);
  } catch {
    return null;
  }
}

/** One row per channel. Prefer a marked WhatsApp number and an explicit Telegram nick. */
export function pushTargets(lines: ExternalLine[]): PushTarget[] {
  const targets: PushTarget[] = [];
  const email = lines.find((line) => emailAddress(line.value));
  if (email) {
    const address = emailAddress(email.value)!;
    targets.push({ channel: "email", label: "Email", value: address, address });
  }
  const phones = lines.filter((line) => internationalPhoneDigits(line.value));
  const phone = phones.find((line) => line.flags?.includes("wa")) ?? phones[0];
  if (phone) {
    const address = internationalPhoneDigits(phone.value)!;
    targets.push({ channel: "whatsapp", label: "WhatsApp", value: phone.value.trim(), address });
  }
  const telegram = lines.find((line) => telegramNick(line.value));
  if (telegram) {
    const address = telegramNick(telegram.value)!;
    targets.push({ channel: "telegram", label: "Telegram", value: `@${address}`, address });
  } else {
    const telegramPhone = phones.find((line) => line.flags?.includes("tg"));
    if (telegramPhone) {
      const address = `+${internationalPhoneDigits(telegramPhone.value)!}`;
      targets.push({ channel: "telegram", label: "Telegram", value: telegramPhone.value.trim(), address });
    }
  }
  return targets;
}

export function pushAddress(lines: ExternalLine[], channel: PushbackChannel): string | null {
  return pushTargets(lines).find((target) => target.channel === channel)?.address ?? null;
}

export type EarlyChannel = "whatsapp" | "telegram";

/**
 * The number on one line. WhatsApp is digits. Telegram on that phone is +digits.
 * A nick on another line is not consulted.
 */
export function lineSwapAddress(value: string, channel: EarlyChannel): string | null {
  const digits = internationalPhoneDigits(value);
  if (!digits) return null;
  if (channel === "whatsapp") return digits;
  return `+${digits}`;
}

/** The line the person tapped. Not the contact-wide pick in `pushTargets`. */
export function earlyLineAddress(
  lines: readonly { id: string; value: string }[],
  lineId: string,
  channel: EarlyChannel,
): string | null {
  const line = lines.find((item) => item.id === lineId);
  if (!line) return null;
  return lineSwapAddress(line.value, channel);
}

export function portfolioText(url: string) {
  return `It was a pleasure meeting you. Here's my portfolio.\n${url}`;
}

/** The guest can open this card. `listed` is not what makes it public. */
export function pushCardIsServed(row: {
  is_public: boolean;
  status: string;
  display_name: string | null;
}): boolean {
  if (!row.is_public) return false;
  if (row.status === "archived" || row.status === "suspended") return false;
  return Boolean(row.display_name?.trim());
}

/** Drop a trailing full stop so the subject does not read "Name.'s portfolio". */
export function subjectName(storedName: string): string {
  return storedName.trim().replace(/\.+$/g, "").trim();
}

export function meetingSubject(storedName: string): string {
  const name = subjectName(storedName);
  if (!name) return "Portfolio";
  return `Portfolio — ${name}`;
}

/** The body never carries the name. The subject does, from the server's display name. */
export function portfolioBody(url: string) {
  return `Hello,\n\nIt was a pleasure meeting you. Here's my portfolio.\n${url}`;
}

export function emailDraft(url: string, storedName: string): { subject: string; text: string } {
  return { subject: meetingSubject(storedName), text: portfolioBody(url) };
}

/** A private card is not offered. `listed` does not decide this. */
export function swapCardOffered(card: { displayName: string; status: string; isPublic?: boolean }): boolean {
  if (card.isPublic === false) return false;
  if (card.status === "archived" || card.status === "suspended") return false;
  return Boolean(card.displayName.trim());
}

/** A card that has left the Swap list is no longer selected. */
export function keptSwapCard(cardId: string | null, offeredIds: readonly string[]): string | null {
  if (!cardId || !offeredIds.includes(cardId)) return null;
  return cardId;
}

export type DraftChoice = {
  contactId: string;
  cardId: string;
  channel: string;
  name: string;
};

/**
 * One recipient, subject, and body. The address keeps its @. Header fields are encoded on their own.
 * A comma, a second header, or a control character is rejected.
 */
export function mailtoHref(address: string, subject: string, body: string): string | null {
  const to = address.trim();
  if (!to || to.length > 320) return null;
  if (/[\u0000-\u0020\u007F]/.test(to)) return null;
  if (/[,;?&#<>()[\]\\"]/.test(to)) return null;
  if ((to.match(/@/g) ?? []).length !== 1) return null;
  const [local, domain] = to.split("@");
  if (!local || !domain || domain.startsWith(".") || domain.endsWith(".") || domain.includes("..")) return null;
  if (to.includes("%")) return null;
  const safeSubject = subject.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();
  const safeBody = body.replace(/\r\n|\r|\n/g, "\n").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
  if (!safeSubject || !safeBody) return null;
  const encodedBody = encodeURIComponent(safeBody.replace(/\n/g, "\r\n"));
  return `mailto:${to}?subject=${encodeURIComponent(safeSubject)}&body=${encodedBody}`;
}

/** A prepared draft belongs only to the selection that asked for it, including the confirmed name. */
export function draftStillCurrent(started: DraftChoice, current: DraftChoice | null): boolean {
  if (!current) return false;
  return (
    started.contactId === current.contactId &&
    started.cardId === current.cardId &&
    started.channel === current.channel &&
    started.name === current.name
  );
}

/** Hide a draft that was already on screen as soon as the selection changes. */
export function visibleDraft<T extends DraftChoice>(draft: T | null, current: DraftChoice): T | null {
  if (!draft || !draftStillCurrent(draft, current)) return null;
  return draft;
}

export function whatsappLink(digits: string, text: string) {
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function telegramLink(address: string, text?: string) {
  return `https://t.me/${address}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

export type SwapReturn = {
  armed: boolean;
  left: boolean;
  blurredAt: number | null;
  armedAt: number;
};

/**
 * A tap that is still focused after this did not open Mail, WhatsApp, or Telegram.
 * Chrome on iPhone can sit on the page for a moment before Mail actually takes it.
 */
export const SWAP_RETURN_ARM_MS = 8000;

const SWAP_HANDOFF_KEY = "aded-swap-handoff";

export type SwapHandoff = { contactId: string; attempt: string; left: boolean };

type HandoffStore = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

export function writeSwapHandoff(store: HandoffStore, mark: SwapHandoff) {
  store.setItem(
    SWAP_HANDOFF_KEY,
    JSON.stringify({ contactId: mark.contactId, attempt: mark.attempt, left: mark.left === true }),
  );
}

export function readSwapHandoffFrom(store: HandoffStore): SwapHandoff | null {
  const raw = store.getItem(SWAP_HANDOFF_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SwapHandoff>;
    if (!parsed || typeof parsed.contactId !== "string" || typeof parsed.attempt !== "string") return null;
    if (!parsed.contactId || !parsed.attempt) return null;
    return { contactId: parsed.contactId, attempt: parsed.attempt, left: parsed.left === true };
  } catch {
    return null;
  }
}

/** The page actually left. A tap alone does not set this. */
export function noteSwapHandoffLeft(store: HandoffStore, contactId: string, attempt: string | null): SwapHandoff | null {
  const mark = readSwapHandoffFrom(store);
  if (!mark || !swapHandoffMatches(mark, contactId, attempt)) return mark;
  if (mark.left) return mark;
  const next = { ...mark, left: true };
  writeSwapHandoff(store, next);
  return next;
}

export function clearSwapHandoff(store: HandoffStore) {
  store.removeItem(SWAP_HANDOFF_KEY);
}

function browserHandoffStore(): HandoffStore | null {
  try {
    if (typeof sessionStorage === "undefined") return null;
    return sessionStorage;
  } catch {
    return null;
  }
}

/** The link was opened for this contact and this attempt. */
export function rememberSwapHandoff(mark: SwapHandoff) {
  const store = browserHandoffStore();
  if (store) writeSwapHandoff(store, mark);
}

export function readSwapHandoff(): SwapHandoff | null {
  const store = browserHandoffStore();
  return store ? readSwapHandoffFrom(store) : null;
}

export function forgetSwapHandoff() {
  const store = browserHandoffStore();
  if (store) clearSwapHandoff(store);
}

export function markSwapHandoffLeft(contactId: string, attempt: string | null) {
  const store = browserHandoffStore();
  if (store) noteSwapHandoffLeft(store, contactId, attempt);
}

/** An old mark does not count for another contact or another open attempt. */
export function swapHandoffMatches(mark: SwapHandoff | null, contactId: string, attempt: string | null): boolean {
  return Boolean(mark && attempt && mark.contactId === contactId && mark.attempt === attempt);
}

/** Chrome is back. Network only if this contact's open attempt actually left. */
export function swapWake(input: {
  mark: SwapHandoff | null;
  contactId: string;
  attempt: string | null;
  left: boolean;
}): "network" | "stay" {
  if (!input.left || !swapHandoffMatches(input.mark, input.contactId, input.attempt)) return "stay";
  return "network";
}

/**
 * A reload reports the page hidden after `pagehide` with `persisted === false`.
 * That is the document going away, not Mail. `null` means the page is still there.
 */
export function shouldRecordSwapLeave(unloadPersisted: boolean | null): boolean {
  return unloadPersisted !== false;
}

/** The Swap page was loaded again. Network only if this attempt had already left the page. */
export function swapRestore(mark: SwapHandoff | null, contactId: string, attempt: string | null): "network" | "stay" {
  if (!mark || mark.contactId !== contactId || attempt || !mark.left) return "stay";
  return "network";
}

export type SwapFooter = "leave" | "need-card" | "preparing" | "retry" | "email" | "whatsapp" | "telegram";

/** One bottom action. OK only while no channel is chosen. */
export function swapFooter(input: {
  cardSelected: boolean;
  channel: "email" | "whatsapp" | "telegram" | null;
  ready: boolean;
  failed: boolean;
}): SwapFooter {
  if (!input.channel) return "leave";
  if (!input.cardSelected) return "need-card";
  if (input.ready) return input.channel;
  if (input.failed) return "retry";
  return "preparing";
}

/** A blur this short is the tap itself, not the mail or messenger sheet. */
export const SWAP_RETURN_BLUR_MS = 400;

const SWAP_IDLE: SwapReturn = { armed: false, left: false, blurredAt: null, armedAt: 0 };

export function armSwapReturn(now: number): SwapReturn {
  return { armed: true, left: false, blurredAt: null, armedAt: now };
}

export function noteSwapHidden(state: SwapReturn): SwapReturn {
  if (!state.armed) return state;
  return { ...state, left: true };
}

export function noteSwapBlur(state: SwapReturn, now: number): SwapReturn {
  if (!state.armed || state.left || state.blurredAt !== null) return state;
  return { ...state, blurredAt: now };
}

/** Send and closing the draft are the same return: the other app had the screen, then ADED is back. */
export function finishSwapReturn(state: SwapReturn, now: number): { state: SwapReturn; openNetwork: boolean } {
  if (!state.armed) return { state, openNetwork: false };
  if (state.left) return { state: SWAP_IDLE, openNetwork: true };
  if (state.blurredAt !== null && now - state.blurredAt >= SWAP_RETURN_BLUR_MS) {
    return { state: SWAP_IDLE, openNetwork: true };
  }
  if (state.blurredAt !== null) return { state: { ...state, blurredAt: null }, openNetwork: false };
  return { state, openNetwork: false };
}

export function expireSwapReturn(state: SwapReturn, now: number, stillHere: boolean): SwapReturn {
  if (!state.armed || state.left || state.blurredAt !== null || !stillHere) return state;
  if (now - state.armedAt < SWAP_RETURN_ARM_MS) return state;
  return SWAP_IDLE;
}

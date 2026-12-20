import type { ContactItem } from "@/shared/types";
import { messengerPhoneDigits, messengerUsername, splitMessengerInput } from "@/shared/services/portfolio-catalog";
import { isAttachmentType } from "@/shared/services/portfolio-limits";

const CONTACT_COPY_TYPES = new Set(["telegram", "whatsapp", "email", "phone"]);

/** Clean value for a long press on the public card. Null means this row is not copied. */
export function publicContactCopyValue(item: ContactItem): string | null {
  if (isAttachmentType(item.type) || item.attachmentId) return null;
  if (item.type === "email") return emailValue(item);
  if (item.type === "phone") return phoneValue(item);
  if (item.type === "telegram") return telegramValue(item);
  if (item.type === "whatsapp") return whatsappValue(item);
  if (CONTACT_COPY_TYPES.has(item.type)) return null;
  return externalUrl(item);
}

function emailValue(item: ContactItem): string | null {
  const raw = stripScheme(item.value, "mailto:") || stripScheme(item.url, "mailto:");
  const email = raw.split("?")[0]?.trim() ?? "";
  return email.includes("@") ? email : null;
}

function phoneValue(item: ContactItem): string | null {
  const raw = stripScheme(item.value, "tel:") || stripScheme(item.url, "tel:");
  return raw || null;
}

function telegramValue(item: ContactItem): string | null {
  const phone = messengerPhone(item, "telegram");
  if (phone) return phone;
  const nick =
    messengerUsername(item.value) ||
    messengerUsername(splitMessengerInput(item.value)?.handle ?? "") ||
    usernameFromUrl(item.url, ["t.me", "telegram.me"]);
  return nick ? `@${nick}` : null;
}

function whatsappValue(item: ContactItem): string | null {
  return messengerPhone(item, "whatsapp");
}

function messengerPhone(item: ContactItem, kind: "telegram" | "whatsapp"): string | null {
  const typed = splitMessengerInput(item.value)?.handle ?? item.value;
  const digits = messengerPhoneDigits(typed) || messengerPhoneDigits(item.value);
  if (digits) return `+${digits}`;
  const fromUrl = phoneFromUrl(item.url, kind);
  return fromUrl;
}

function phoneFromUrl(raw: string, kind: "telegram" | "whatsapp"): string | null {
  const url = httpUrl(raw);
  if (!url) return null;
  const host = url.hostname.replace(/^www\./i, "").toLowerCase();
  const first = url.pathname.split("/").filter(Boolean)[0] ?? "";
  if (kind === "telegram" && (host === "t.me" || host === "telegram.me") && /^\+\d+$/.test(first)) return first;
  if (kind === "whatsapp" && (host === "wa.me" || host === "whatsapp.com" || host.endsWith(".whatsapp.com"))) {
    if (/^\d+$/.test(first)) return `+${first}`;
  }
  return null;
}

function usernameFromUrl(raw: string, hosts: string[]): string | null {
  const url = httpUrl(raw);
  if (!url) return null;
  const host = url.hostname.replace(/^www\./i, "").toLowerCase();
  if (!hosts.includes(host)) return null;
  const first = url.pathname.split("/").filter(Boolean)[0] ?? "";
  return messengerUsername(first);
}

/** Full stored URL, including the original query. Tracking and app paths are refused. */
function externalUrl(item: ContactItem): string | null {
  return absoluteExternal(item.url) ?? absoluteExternal(item.value);
}

function absoluteExternal(raw: string): string | null {
  const value = raw.trim();
  if (!value || value.startsWith("/") || value.startsWith("data:") || value.startsWith("blob:")) return null;
  if (/^(mailto:|tel:)/i.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.protocol === "http:" || url.protocol === "https:") return value;
    if (url.protocol.endsWith(":") && url.protocol !== "javascript:" && url.protocol !== "file:") return value;
  } catch {
    return null;
  }
  return null;
}

function httpUrl(raw: string): URL | null {
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url;
  } catch {
    return null;
  }
}

function stripScheme(raw: string, scheme: string): string {
  const value = raw.trim();
  if (!value) return "";
  return value.toLowerCase().startsWith(scheme) ? value.slice(scheme.length).trim() : value;
}

/** Safari accepts a clipboard write only when it starts inside the gesture. */
export function beginClipboardWrite(): {
  resolve: (text: string) => void;
  reject: () => void;
  done: Promise<boolean>;
} | null {
  if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) return null;
  let resolveText: (text: string) => void = () => {};
  let rejectText: () => void = () => {};
  const textPromise = new Promise<string>((resolve, reject) => {
    resolveText = resolve;
    rejectText = () => reject(new Error("copy cancelled"));
  });
  const blobPromise = textPromise.then((text) => new Blob([text], { type: "text/plain" }));
  try {
    const done = navigator.clipboard
      .write([new ClipboardItem({ "text/plain": blobPromise })])
      .then(() => true)
      .catch(() => false);
    return { resolve: resolveText, reject: rejectText, done };
  } catch {
    rejectText();
    return null;
  }
}

export async function writeClipboardText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // The gesture may already have ended. The field fallback still runs in the same turn when it can.
  }
  return copyWithField(text);
}

function copyWithField(text: string): boolean {
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.position = "fixed";
  field.style.left = "-9999px";
  field.style.top = "0";
  document.body.appendChild(field);
  field.focus();
  field.select();
  field.setSelectionRange(0, text.length);
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  }
  field.remove();
  return copied;
}

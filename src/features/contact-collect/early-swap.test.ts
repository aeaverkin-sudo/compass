import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import test from "node:test";
import { pathToFileURL } from "node:url";
import type { ExternalLine } from "./types.ts";

register(new URL("./voice-reading.alias-hook.mjs", import.meta.url), pathToFileURL("./"));

const { earlyLineAddress, portfolioText, pushTargets, telegramLink, whatsappLink } = await import("./pushback.ts");
const { acceptEarlyOpen, earlyLeaveDecision, earlyLinkMatches, earlySwapStillCurrent } = await import("./early-swap.ts");
const { commitContactDraft, contactDraftPayload, sameStoredDraft } = await import("./new-contact-draft.ts");

const key = {
  ownerId: "owner-a",
  lineId: "line-2",
  address: "447700900222",
  channel: "whatsapp" as const,
  cardId: "card-a",
  openId: 4,
};

function draft(photo: string | null = null) {
  return {
    name: "",
    position: "Editor",
    company: "Harbor",
    headerField: "position" as const,
    note: "Met at the door",
    lines: [{ value: "+44 7700 900222", flags: ["wa" as const] }],
    photo,
    source: "manual" as const,
  };
}

test("a tapped line keeps its own number, and a nick on another line is not used", () => {
  const lines = [
    { id: "line-1", value: "+44 7700 900111" },
    { id: "line-2", value: "+44 7700 900222" },
  ];
  assert.equal(earlyLineAddress(lines, "line-2", "whatsapp"), "447700900222");
  assert.equal(earlyLineAddress(lines, "line-2", "telegram"), "+447700900222");
  assert.equal(earlyLineAddress(lines, "line-1", "whatsapp"), "447700900111");
  assert.equal(earlyLineAddress(lines, "line-1", "telegram"), "+447700900111");
  assert.equal(earlyLineAddress(lines, "missing", "whatsapp"), null);
  assert.equal(earlyLineAddress([{ id: "nick", value: "@othernick" }], "nick", "telegram"), null);
  assert.equal(earlyLineAddress([{ id: "local", value: "07700900222" }], "local", "whatsapp"), null);

  const saved: ExternalLine[] = [
    { value: "@othernick", type: "telegram" },
    { value: "+44 7700 900222", type: "phone", flags: ["tg"] },
  ];
  assert.equal(pushTargets(saved).find((target) => target.channel === "telegram")?.address, "othernick");
  assert.equal(earlyLineAddress([{ id: "line-2", value: "+44 7700 900222" }], "line-2", "telegram"), "+447700900222");
});

test("a late reply for another number, channel, portfolio, line, owner, or opening is dropped", () => {
  const open = whatsappLink(key.address, portfolioText("https://cards.test/c/token"));
  assert.equal(acceptEarlyOpen(key, key, open), open);
  assert.equal(earlySwapStillCurrent(key, { ...key, address: "447700900111" }), false);
  assert.equal(acceptEarlyOpen(key, { ...key, address: "447700900111" }, open), null);
  assert.equal(acceptEarlyOpen(key, { ...key, channel: "telegram" }, open), null);
  assert.equal(acceptEarlyOpen(key, { ...key, cardId: "card-b" }, open), null);
  assert.equal(acceptEarlyOpen(key, { ...key, lineId: "line-1" }, open), null);
  assert.equal(acceptEarlyOpen(key, { ...key, ownerId: "owner-b" }, open), null);
  assert.equal(acceptEarlyOpen(key, { ...key, openId: 5 }, open), null);
  assert.equal(acceptEarlyOpen(key, null, open), null);
  assert.equal(acceptEarlyOpen(key, key, telegramLink("+447700900222", "hello")), null);
  assert.equal(acceptEarlyOpen(key, key, "https://evil.test/447700900222"), null);
  assert.equal(earlyLinkMatches("whatsapp", key.address, open), true);
  assert.equal(earlyLinkMatches("whatsapp", "447700900111", open), false);
  const telegramKey = { ...key, channel: "telegram" as const, address: "+447700900222" };
  const telegramOpen = telegramLink(telegramKey.address, portfolioText("https://cards.test/c/token"));
  assert.equal(acceptEarlyOpen(telegramKey, telegramKey, telegramOpen), telegramOpen);
  assert.equal(acceptEarlyOpen(telegramKey, { ...telegramKey, address: "+447700900111" }, telegramOpen), null);
});

test("leaving waits for the photo and a full draft, and does not leave when either fails", () => {
  const href = "https://wa.me/447700900222?text=hello";
  assert.deepEqual(earlyLeaveDecision({ href, photoPending: true, draftSaved: true }), {
    leave: false,
    error: "The photo is still saving.",
  });
  assert.deepEqual(earlyLeaveDecision({ href, photoPending: false, draftSaved: false }), {
    leave: false,
    error: "Could not keep this draft.",
  });
  assert.deepEqual(earlyLeaveDecision({ href: null, photoPending: false, draftSaved: true }), {
    leave: false,
    error: "Could not prepare the link.",
  });
  assert.deepEqual(earlyLeaveDecision({ href, photoPending: false, draftSaved: true }), { leave: true, href });
});

test("a full draft is stored with its photo, and a failed store does not replace what is already there", () => {
  const photo = "data:image/jpeg;base64,aaaa";
  const record = draft(photo);
  let value: string | null = "{\"kept\":true}";
  const thrown = commitContactDraft("owner-a", record, {
    getItem: () => value,
    setItem: () => {
      throw new Error("quota");
    },
  });
  assert.equal(thrown.ok, false);
  assert.equal(value, "{\"kept\":true}");

  let stored: string | null = null;
  const saved = commitContactDraft("owner-a", record, {
    getItem: () => stored,
    setItem: (_key, next) => {
      stored = next;
    },
  });
  assert.equal(saved.ok, true);
  if (!saved.ok) return;
  const parsed = JSON.parse(saved.payload) as { photo?: string; note?: string; name?: string; lines?: { flags?: string[] }[] };
  assert.equal(parsed.photo, photo);
  assert.equal(parsed.note, "Met at the door");
  assert.equal(parsed.name, "");
  assert.deepEqual(parsed.lines?.[0]?.flags, ["wa"]);
  assert.equal(sameStoredDraft(saved.payload, record), true);
  assert.equal(sameStoredDraft(saved.payload, { ...record, name: "Ada" }), false);
  assert.equal(contactDraftPayload(record), saved.payload);

  let mismatched: string | null = null;
  const dropped = commitContactDraft("owner-a", record, {
    getItem: () => (mismatched ? mismatched.replace(photo, "") : null),
    setItem: (_key, next) => {
      mismatched = next;
    },
  });
  assert.equal(dropped.ok, false);
  assert.equal(commitContactDraft("", record, { getItem: () => null, setItem: () => undefined }).ok, false);
});

test("early swap does not use the saved-contact mark, and the new contact form does not open a window for edit", () => {
  const route = readFileSync(new URL("../../app/api/external-contacts/early-swap/route.ts", import.meta.url), "utf8");
  const handler = readFileSync(new URL("./early-swap-request.ts", import.meta.url), "utf8");
  const sheet = readFileSync(new URL("./early-swap-sheet.tsx", import.meta.url), "utf8");
  const form = readFileSync(new URL("./new-contact-form.tsx", import.meta.url), "utf8");
  const draftFile = readFileSync(new URL("./new-contact-draft.ts", import.meta.url), "utf8");
  const savedRoute = readFileSync(new URL("../../app/api/external-contacts/[id]/pushback/route.ts", import.meta.url), "utf8");

  assert.match(route, /readOwnedPortfolio/);
  assert.match(route, /requireOwnerId/);
  assert.match(route, /publicCardPath/);
  assert.equal(route.includes("markExternalPushback"), false);
  assert.equal(route.includes("readExternalContact"), false);
  assert.equal(route.includes("pushback_at"), false);
  assert.equal(handler.includes("markExternalPushback"), false);
  assert.equal(handler.includes("external_contacts"), false);
  assert.equal(handler.includes("pushback_at"), false);
  assert.match(handler, /portfolioText\(url\)/);
  assert.match(savedRoute, /markExternalPushback/);

  assert.match(form, /earlyLineAddress/);
  assert.match(form, /location\.assign/);
  assert.equal(form.includes("window.open"), false);
  assert.equal(form.includes("pushTargets"), false);
  assert.equal(form.includes("rememberSwapHandoff"), false);
  assert.equal(form.includes("aded-swap-handoff"), false);
  assert.equal(form.includes("pushbackAt"), false);
  assert.equal(form.split("<EarlySwapSheet").length - 1, 1);
  const editAt = form.indexOf('title="Edit"');
  const sheetAt = form.indexOf("<EarlySwapSheet");
  assert.ok(editAt > 0 && sheetAt > editAt);

  assert.match(sheet, /VIA WHATSAPP/);
  assert.match(sheet, /VIA TELEGRAM/);
  assert.match(sheet, /No portfolio available\./);
  assert.match(sheet, /Swap back/);
  assert.equal(sheet.includes("Choose portfolio"), false);
  assert.equal(sheet.includes("CHOOSE PORTFOLIO"), false);
  assert.match(sheet, /Dialog\.Overlay/);
  assert.match(sheet, /Dialog\.Title/);
  assert.match(sheet, /w-\[290px\]/);
  assert.match(sheet, /size-6/);
  assert.match(sheet, /t-caps/);
  assert.equal(sheet.includes("font-bold"), false);
  assert.equal(sheet.includes("pushTargets"), false);
  assert.equal(sheet.includes("rememberSwapHandoff"), false);
  assert.match(sheet, /type="button"/);

  const writeAt = draftFile.indexOf("export function writeContactDraft");
  const commitAt = draftFile.indexOf("export function commitContactDraft");
  assert.ok(commitAt > 0 && writeAt > commitAt);
  assert.match(draftFile.slice(writeAt), /photo: null/);
  assert.equal(draftFile.slice(commitAt, writeAt).includes("photo: null"), false);
});

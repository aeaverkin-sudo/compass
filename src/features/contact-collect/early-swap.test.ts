import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import test from "node:test";
import { pathToFileURL } from "node:url";
import type { ExternalLine } from "./types.ts";

register(new URL("./voice-reading.alias-hook.mjs", import.meta.url), pathToFileURL("./"));

const { earlyLineAddress, portfolioText, pushTargets, telegramLink, whatsappLink } = await import("./pushback.ts");
const { acceptEarlyOpen, earlyLinkMatches, earlySwapBlocked, earlySwapStillCurrent, planEarlyLeave, clearDraftPhoto, pickDraftPhoto, settleDraftPhoto, storedDraftPhoto } = await import("./early-swap.ts");
const { commitContactDraft, contactDraftPayload, parseContactDraft, sameStoredDraft } = await import("./new-contact-draft.ts");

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

test("save in progress never commits or leaves, and a failed new photo does not keep the previous one", () => {
  const href = "https://wa.me/447700900222?text=hello";
  const photoA = "data:image/jpeg;base64,QQ==";
  const photoB = "data:image/jpeg;base64,Qg==";
  const photoC = "data:image/jpeg;base64,Qw==";
  const idle = { href, busy: false, uploading: false, navigating: false };

  let phase = storedDraftPhoto(photoA, 1);
  phase = pickDraftPhoto(2);
  phase = settleDraftPhoto(phase, 2, photoB);
  assert.equal(phase.status, "ready");
  let stored: string | null = null;
  const memory = {
    getItem: () => stored,
    setItem: (_key: string, value: string) => {
      stored = value;
    },
  };
  const replaced = planEarlyLeave({
    ...idle,
    photo: phase,
    commit: (photo) => commitContactDraft("owner-a", draft(photo), memory),
  });
  assert.equal(replaced.leave, true);
  assert.equal(parseContactDraft(stored ?? "")?.photo, photoB);
  assert.notEqual(parseContactDraft(stored ?? "")?.photo, photoA);

  phase = storedDraftPhoto(photoA, 1);
  phase = pickDraftPhoto(2);
  phase = settleDraftPhoto(phase, 2, null);
  assert.equal(phase.status, "failed");
  let writes = 0;
  const failedPick = planEarlyLeave({
    ...idle,
    photo: phase,
    commit: () => {
      writes += 1;
      return { ok: true, payload: "stale" };
    },
  });
  assert.equal(failedPick.leave, false);
  if (!failedPick.leave) assert.equal(failedPick.error, "The photo could not be saved.");
  assert.equal(writes, 0);

  phase = pickDraftPhoto(1);
  phase = settleDraftPhoto(phase, 1, null);
  const firstFailed = planEarlyLeave({
    ...idle,
    photo: phase,
    commit: () => {
      writes += 1;
      return { ok: true, payload: "first" };
    },
  });
  assert.equal(firstFailed.leave, false);
  assert.equal(writes, 0);

  phase = pickDraftPhoto(1);
  phase = settleDraftPhoto(phase, 1, photoA);
  phase = pickDraftPhoto(2);
  phase = pickDraftPhoto(3);
  const lateB = settleDraftPhoto(phase, 2, photoB);
  assert.equal(lateB.status, "pending");
  if (lateB.status === "pending") assert.equal(lateB.ticket, 3);
  phase = settleDraftPhoto(lateB, 3, photoC);
  assert.equal(phase.status, "ready");
  if (phase.status === "ready") assert.equal(phase.photo, photoC);

  phase = clearDraftPhoto();
  phase = settleDraftPhoto(phase, 3, photoA);
  assert.equal(phase.status, "empty");
  const removed = planEarlyLeave({
    ...idle,
    photo: phase,
    commit: (photo) => commitContactDraft("owner-a", draft(photo), memory),
  });
  assert.equal(removed.leave, true);
  assert.equal(parseContactDraft(stored ?? "")?.photo, null);

  const duringSave = planEarlyLeave({
    ...idle,
    busy: true,
    photo: storedDraftPhoto(photoB, 2),
    commit: () => {
      writes += 1;
      return { ok: true, payload: "saved-during-save" };
    },
  });
  assert.equal(duringSave.leave, false);
  if (!duringSave.leave) assert.equal(duringSave.error, "Save is still finishing.");
  assert.equal(writes, 0);
  assert.equal(earlySwapBlocked({ busy: true, uploading: false, navigating: false }), true);
  assert.equal(earlySwapBlocked({ busy: false, uploading: true, navigating: false }), true);
  assert.equal(earlySwapBlocked({ busy: false, uploading: false, navigating: true }), true);
  assert.equal(earlySwapBlocked({ busy: false, uploading: false, navigating: false }), false);

  const stillPreparing = planEarlyLeave({
    ...idle,
    photo: pickDraftPhoto(4),
    commit: () => {
      writes += 1;
      return { ok: true, payload: "pending" };
    },
  });
  assert.equal(stillPreparing.leave, false);
  if (!stillPreparing.leave) assert.equal(stillPreparing.error, "The photo is still saving.");
  assert.equal(writes, 0);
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

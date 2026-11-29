import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";
import { pathToFileURL } from "node:url";
import type { ContactItem, ContactType } from "@/shared/types";

register(new URL("../../features/contact-collect/voice-reading.alias-hook.mjs", import.meta.url), pathToFileURL("./"));

const { composeCard, lineCaption } = await import("./card-zones.ts");

function item(type: ContactType, url: string, label = ""): ContactItem {
  return { id: "1", type, label, value: url, url, order: 0 };
}

function shown(type: ContactType, url: string, label = "") {
  const row = composeCard([item(type, url, label)]).zones.flatMap((zone) => zone.rows)[0];
  assert.ok(row, `${type} row is missing`);
  return lineCaption(row.axis, row.value);
}

test("a profile nick keeps the platform, a playlist or video is only the platform", () => {
  assert.equal(shown("instagram", "https://instagram.com/adedcard"), "Instagram / @adedcard");
  assert.equal(shown("linkedin", "https://www.linkedin.com/in/anton"), "LinkedIn / @anton");
  assert.equal(shown("behance", "https://www.behance.net/anton"), "Behance / @anton");
  assert.equal(shown("spotify", "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M"), "Spotify");
  assert.equal(shown("youtube", "https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "YouTube");
  assert.equal(shown("youtube", "https://youtu.be/dQw4w9WgXcQ"), "YouTube");
  assert.equal(shown("applemusic", "https://music.apple.com/us/album/example/123"), "Apple Music");
});

test("mail, phone, a website, a file, and a renamed line stay as they are", () => {
  assert.equal(shown("email", "hello@company.com"), "hello@company.com");
  assert.equal(shown("phone", "+1 415 555 0100"), "+1 415 555 0100");
  assert.equal(shown("website", "https://company.com/about"), "company.com");
  assert.equal(shown("spotify", "https://open.spotify.com/playlist/abc", "Night drive"), "Night drive");
  const file = item("pdf", "Portfolio 2026.pdf");
  const row = composeCard([file]).zones.flatMap((zone) => zone.rows)[0];
  assert.equal(lineCaption(row?.axis ?? "", row?.value ?? ""), "PDF / Portfolio 2026.pdf");
});

test("two links of one platform read the same when neither has a nick", () => {
  const first = shown("spotify", "https://open.spotify.com/playlist/aaa");
  const second = shown("spotify", "https://open.spotify.com/track/bbb");
  assert.equal(first, second);
  assert.equal(first.includes(" / "), false);
});

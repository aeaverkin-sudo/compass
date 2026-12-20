import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";
import { pathToFileURL } from "node:url";
import type { ContactItem } from "@/shared/types";

register(new URL("../../features/contact-collect/voice-reading.alias-hook.mjs", import.meta.url), pathToFileURL("./"));

const { publicContactCopyValue } = await import("./public-contact-copy.ts");

function item(partial: Partial<ContactItem> & Pick<ContactItem, "type" | "value" | "url">): ContactItem {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    label: "",
    order: 0,
    ...partial,
  };
}

test("telegram copies the username or the phone, not the profile link", () => {
  assert.equal(
    publicContactCopyValue(item({ type: "telegram", value: "@nina", url: "https://t.me/nina" })),
    "@nina",
  );
  assert.equal(
    publicContactCopyValue(item({ type: "telegram", value: "+351912345678", url: "https://t.me/+351912345678" })),
    "+351912345678",
  );
});

test("whatsapp and phone copy the number with its international code", () => {
  assert.equal(
    publicContactCopyValue(item({ type: "whatsapp", value: "+351 912 345 678", url: "https://wa.me/351912345678" })),
    "+351912345678",
  );
  assert.equal(
    publicContactCopyValue(item({ type: "phone", value: "+351 912 345 678", url: "tel:+351912345678" })),
    "+351 912 345 678",
  );
});

test("email copies the address without mailto", () => {
  assert.equal(
    publicContactCopyValue(item({ type: "email", value: "nina@example.com", url: "mailto:nina@example.com" })),
    "nina@example.com",
  );
});

test("an external link copies the stored URL with its original query", () => {
  const url = "https://instagram.com/nina?igsh=abc";
  assert.equal(publicContactCopyValue(item({ type: "instagram", value: url, url })), url);
  assert.equal(
    publicContactCopyValue(item({ type: "website", value: "https://example.com/a?x=1", url: "https://example.com/a?x=1" })),
    "https://example.com/a?x=1",
  );
});

test("files, photos, and app paths are not copied", () => {
  assert.equal(
    publicContactCopyValue(
      item({ type: "pdf", value: "Deck", url: "/f/11111111-1111-4111-8111-111111111111", attachmentId: "11111111-1111-4111-8111-111111111111" }),
    ),
    null,
  );
  assert.equal(publicContactCopyValue(item({ type: "photo", value: "Shot", url: "/f/11111111-1111-4111-8111-111111111111" })), null);
  assert.equal(publicContactCopyValue(item({ type: "website", value: "Card", url: "/r/token/item" })), null);
  assert.equal(publicContactCopyValue(item({ type: "text", value: "Hello", url: "" })), null);
});

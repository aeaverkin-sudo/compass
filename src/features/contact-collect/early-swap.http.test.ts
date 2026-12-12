import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { register } from "node:module";
import test from "node:test";
import { pathToFileURL } from "node:url";

register(new URL("./voice-reading.alias-hook.mjs", import.meta.url), pathToFileURL("./"));

const { handleEarlySwap } = await import("./early-swap-request.ts");

const OWNER = "550e8400-e29b-41d4-a716-446655440000";
const CARD = "6ba7b810-9dad-41d1-80b4-00c04fd430c8";
const HIDDEN = "6ba7b811-9dad-41d1-80b4-00c04fd430c8";
const PORTFOLIO = "https://cards.test/c/token";
const THROW = "6ba7b812-9dad-41d1-80b4-00c04fd430c8";

test("early swap prepares one link and does not write a contact, a photo, or a Swap mark", async () => {
  const calls: string[] = [];
  let owner: { ok: true; id: string } | { ok: false; status: number; error: string } = { ok: true, id: OWNER };
  const server = createServer(async (request: IncomingMessage, response: ServerResponse) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const incoming = new Request("http://127.0.0.1/api/external-contacts/early-swap", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": String(Buffer.concat(chunks).length),
      },
      body: Buffer.concat(chunks),
    });
    const handled = await handleEarlySwap(incoming, {
      owner: async () => {
        calls.push("owner");
        return owner;
      },
      portfolio: async (ownerId, cardId) => {
        calls.push(`portfolio:${ownerId}:${cardId}`);
        if (cardId === THROW) throw new Error("boom");
        if (cardId !== CARD) return { ok: false, status: 404, error: "Portfolio not found." };
        return { ok: true, url: PORTFOLIO, name: "Harbor" };
      },
    });
    const text = await handled.text();
    response.writeHead(handled.status, {
      "Content-Type": "application/json",
      "Cache-Control": handled.headers.get("cache-control") ?? "",
    });
    response.end(text);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  const origin = `http://127.0.0.1:${address.port}`;
  const post = (payload: unknown, raw?: string) =>
    fetch(origin, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: raw ?? JSON.stringify(payload),
    });

  try {
    owner = { ok: false, status: 401, error: "Unauthorized" };
    const signedOut = await post({ cardId: CARD, channel: "whatsapp", address: "+44 7700 900111" });
    assert.equal(signedOut.status, 401);
    assert.equal(signedOut.headers.get("cache-control"), "no-store");
    assert.equal((await signedOut.json()).error, "Unauthorized");

    owner = { ok: false, status: 401, error: "Sign in" };
    const anonymous = await post({ cardId: CARD, channel: "whatsapp", address: "+44 7700 900111" });
    assert.equal(anonymous.status, 401);
    assert.equal((await anonymous.json()).error, "Sign in");
    assert.equal(calls.some((call) => call.startsWith("portfolio")), false);

    owner = { ok: true, id: OWNER };
    calls.length = 0;
    const ready = await post({ cardId: CARD, channel: "whatsapp", address: "+44 7700 900111" });
    assert.equal(ready.status, 200);
    assert.equal(ready.headers.get("cache-control"), "no-store");
    const readyBody = (await ready.json()) as { ok?: boolean; open?: string; text?: string; name?: string };
    assert.equal(readyBody.ok, true);
    assert.equal(readyBody.text, undefined);
    assert.equal(readyBody.name, undefined);
    const whatsapp = new URL(readyBody.open ?? "");
    assert.equal(whatsapp.origin, "https://wa.me");
    assert.equal(whatsapp.pathname, "/447700900111");
    assert.equal(
      whatsapp.searchParams.get("text"),
      "It was a pleasure meeting you. Here's my portfolio.\nhttps://cards.test/c/token",
    );
    assert.equal(whatsapp.searchParams.get("text")?.includes("Harbor"), false);
    assert.equal(whatsapp.searchParams.get("text")?.includes("Met at the door"), false);
    assert.deepEqual(calls, ["owner", `portfolio:${OWNER}:${CARD}`]);

    const second = await post({ cardId: CARD, channel: "telegram", address: "+44 7700 900222" });
    assert.equal(second.status, 200);
    const telegram = new URL(((await second.json()) as { open: string }).open);
    assert.equal(telegram.origin, "https://t.me");
    assert.equal(decodeURIComponent(telegram.pathname), "/+447700900222");
    assert.equal(telegram.pathname.includes("900111"), false);
    assert.equal(
      telegram.searchParams.get("text"),
      "It was a pleasure meeting you. Here's my portfolio.\nhttps://cards.test/c/token",
    );

    const firstAgain = await post({ cardId: CARD, channel: "telegram", address: "+44 7700 900111" });
    const firstTelegram = new URL(((await firstAgain.json()) as { open: string }).open);
    assert.equal(decodeURIComponent(firstTelegram.pathname), "/+447700900111");

    for (const [cardId, status] of [
      [HIDDEN, 404],
      ["00000000-0000-0000-0000-000000000000", 404],
      ["not-a-card", 400],
    ] as const) {
      const refused = await post({ cardId, channel: "whatsapp", address: "+44 7700 900111" });
      assert.equal(refused.status, status);
      const body = (await refused.json()) as { open?: string };
      assert.equal(body.open, undefined);
    }

    const lookedUp = calls.filter((call) => call.startsWith("portfolio")).length;
    const bad = [
      { cardId: CARD, channel: "email", address: "+44 7700 900111" },
      { cardId: CARD, channel: "sms", address: "+44 7700 900111" },
      { cardId: CARD, channel: "whatsapp", address: "07700900111" },
      { cardId: CARD, channel: "whatsapp", address: "not a phone" },
      { cardId: CARD, channel: "whatsapp", address: "" },
      { cardId: CARD, channel: "whatsapp", address: "+44 7700 900111", url: "https://evil.test" },
      { cardId: CARD, channel: "whatsapp", address: "+44 7700 900111", text: "send this" },
      { cardId: CARD, channel: "whatsapp", address: "+44 7700 900111", ownerId: OWNER },
      { cardId: CARD, channel: "whatsapp", address: "+44 7700 900111", contactId: CARD },
    ];
    for (const payload of bad) {
      const refused = await post(payload);
      assert.equal(refused.status, 400);
      assert.equal(refused.headers.get("cache-control"), "no-store");
      const body = (await refused.json()) as { open?: string };
      assert.equal(body.open, undefined);
    }
    assert.equal((await post({}, "{")).status, 400);
    assert.equal((await post([], undefined)).status, 400);
    assert.equal((await post({ cardId: CARD, channel: "whatsapp", address: `+${"1".repeat(80)}` })).status, 400);
    assert.equal(calls.filter((call) => call.startsWith("portfolio")).length, lookedUp);

    const broken = await post({ cardId: THROW, channel: "whatsapp", address: "+44 7700 900111" });
    assert.equal(broken.status, 500);
    const brokenBody = (await broken.json()) as { error?: string; open?: string };
    assert.equal(brokenBody.error, "Could not prepare the link.");
    assert.equal(brokenBody.open, undefined);
    assert.equal(brokenBody.error?.includes("boom"), false);
    assert.equal(calls.some((call) => call.includes("mark")), false);
    assert.equal(calls.some((call) => call.includes("insert")), false);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
});

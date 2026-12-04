import assert from "node:assert/strict";
import { register } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

register(new URL("./wallet-fakes/hook.mjs", import.meta.url), pathToFileURL("./"));

process.env.APPLE_PASS_TYPE_ID = "pass.test.example";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-secret";

const api = fileURLToPath(new URL("../../app/api/", import.meta.url));
const passRoute = await import(
  pathToFileURL(join(api, "wallet/v1/devices/[deviceLibraryIdentifier]/registrations/[passTypeIdentifier]/[serialNumber]/route.ts")).href
);
const statusRoute = await import(pathToFileURL(join(api, "wallet/status/route.ts")).href);
const { passAuthenticationToken, walletSerialFor } = await import("./wallet-serial.ts");
const { cachedWalletStatus, cardInWallet } = await import("../lib/wallet-client.ts");

type Row = { device: string; serial: string };
type Fake = {
  rows: Row[];
  cards: { id: string; owner_id: string }[];
  users: Map<string, { id: string; app_metadata: Record<string, unknown> }>;
  owner: string | null;
  fail: Partial<Record<"upsert" | "delete" | "select" | "cards" | "getUser" | "updateUser", boolean>>;
};

const OWNER = "550e8400-e29b-41d4-a716-446655440000";
const CARD = "6ba7b810-9dad-41d1-80b4-00c04fd430c8";
const FIRST = "firstiphone000001";
const SECOND = "secondiphone00002";
const SERIAL = walletSerialFor(OWNER, 1);

function fake(): Fake {
  return (globalThis as unknown as { walletFake: Fake }).walletFake;
}

function reset() {
  (globalThis as unknown as { walletFake: Fake }).walletFake = {
    rows: [],
    cards: [{ id: CARD, owner_id: OWNER }],
    users: new Map([[OWNER, { id: OWNER, app_metadata: { wallet_cards: [{ cardId: CARD, slot: 1 }] } }]]),
    owner: OWNER,
    fail: {},
  };
}

function passCall(method: "POST" | "DELETE", device: string) {
  const url = `https://adedme.com/api/wallet/v1/devices/${device}/registrations/pass.test.example/${SERIAL}`;
  const request = new Request(url, {
    method,
    headers: { Authorization: `ApplePass ${passAuthenticationToken(SERIAL)}`, "Content-Type": "application/json" },
    body: method === "POST" ? JSON.stringify({ pushToken: "a".repeat(64) }) : undefined,
  });
  const params = Promise.resolve({ deviceLibraryIdentifier: device, passTypeIdentifier: "pass.test.example", serialNumber: SERIAL });
  return (method === "POST" ? passRoute.POST : passRoute.DELETE)(request, { params }) as Promise<Response>;
}

async function status() {
  const response = (await statusRoute.GET(new Request(`https://adedme.com/api/wallet/status?card=${CARD}`))) as Response;
  return { code: response.status, body: (await response.json()) as { configured: boolean; added?: boolean } };
}

const metadataDevices = () => (fake().users.get(OWNER)!.app_metadata.wallet_devices as Row[] | undefined) ?? [];

test("register writes the row and the account, then answers 201, and 200 the second time", async () => {
  reset();
  assert.equal((await passCall("POST", FIRST)).status, 201);
  assert.equal(fake().rows.length, 1);
  assert.equal(metadataDevices().length, 1);
  assert.equal((await passCall("POST", FIRST)).status, 200);
  assert.equal(fake().rows.length, 1);
});

test("register answers 500 when the row write fails, and leaves the account alone", async () => {
  reset();
  fake().fail.upsert = true;
  assert.equal((await passCall("POST", FIRST)).status, 500);
  assert.equal(fake().rows.length, 0);
  assert.equal(metadataDevices().length, 0);
});

test("register answers 500 when the account write fails", async () => {
  reset();
  fake().fail.updateUser = true;
  assert.equal((await passCall("POST", FIRST)).status, 500);
});

test("register answers 500 when the account read fails", async () => {
  reset();
  fake().fail.getUser = true;
  assert.equal((await passCall("POST", FIRST)).status, 500);
});

test("unregister answers 200 once the row is gone, and 200 again when it already is", async () => {
  reset();
  await passCall("POST", FIRST);
  assert.equal((await passCall("DELETE", FIRST)).status, 200);
  assert.equal(fake().rows.length, 0);
  assert.equal(metadataDevices().length, 0);
  assert.equal((await passCall("DELETE", FIRST)).status, 200);
});

test("unregister answers 500 when the delete fails, and the row stays", async () => {
  reset();
  await passCall("POST", FIRST);
  fake().fail.delete = true;
  assert.equal((await passCall("DELETE", FIRST)).status, 500);
  assert.equal(fake().rows.length, 1);
  assert.equal((await status()).body.added, true);
});

test("unregister answers 500 when the account write fails after the row is gone", async () => {
  reset();
  await passCall("POST", FIRST);
  fake().fail.updateUser = true;
  assert.equal((await passCall("DELETE", FIRST)).status, 500);
});

test("two iPhones: In Wallet until the second one removes the pass", async () => {
  reset();
  await passCall("POST", FIRST);
  await passCall("POST", SECOND);
  assert.deepEqual(await status(), { code: 200, body: { configured: true, added: true } });
  await passCall("DELETE", FIRST);
  assert.deepEqual(await status(), { code: 200, body: { configured: true, added: true } });
  await passCall("DELETE", SECOND);
  assert.deepEqual(await status(), { code: 200, body: { configured: true, added: false } });
});

for (const broken of ["select", "cards", "getUser"] as const) {
  test(`status answers 500 without an answer when the ${broken} read fails`, async () => {
    reset();
    await passCall("POST", FIRST);
    fake().fail[broken] = true;
    const read = await status();
    assert.equal(read.code, 500);
    assert.equal("added" in read.body, false);
  });
}

test("the client keeps the last confirmed status when the read fails", async () => {
  reset();
  await passCall("POST", FIRST);
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => statusRoute.GET(new Request(new URL(String(input), "https://adedme.com")))) as typeof fetch;
  try {
    assert.equal(await cardInWallet(CARD), true);
    fake().fail.select = true;
    assert.equal(await cardInWallet(CARD), null);
    assert.equal(cachedWalletStatus(CARD), true);
  } finally {
    globalThis.fetch = realFetch;
  }
});

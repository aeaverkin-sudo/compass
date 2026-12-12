import {
  lineSwapAddress,
  portfolioText,
  telegramLink,
  whatsappLink,
  type EarlyChannel,
} from "@/features/contact-collect/pushback";
import type { PushbackOwner, PushbackPortfolio } from "@/features/contact-collect/pushback-request";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ADDRESS_MAX = 64;
const BODY_MAX = 2000;

export type EarlySwapDeps = {
  owner: () => Promise<PushbackOwner>;
  /** The caller's own public portfolio. A miss is a refusal, not a public card. */
  portfolio: (ownerId: string, cardId: string) => Promise<PushbackPortfolio>;
};

function noStore(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function refused() {
  return noStore({ error: "Choose a portfolio and where to send it." }, 400);
}

function readBody(raw: string): { cardId: string; channel: EarlyChannel; address: string } | null {
  if (raw.length > BODY_MAX) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (key !== "cardId" && key !== "channel" && key !== "address") return null;
  }
  if (typeof record.cardId !== "string" || typeof record.channel !== "string" || typeof record.address !== "string") {
    return null;
  }
  if (record.channel !== "whatsapp" && record.channel !== "telegram") return null;
  if (!UUID_RE.test(record.cardId)) return null;
  if (!record.address.trim() || record.address.length > ADDRESS_MAX) return null;
  return { cardId: record.cardId, channel: record.channel, address: record.address };
}

function portfolioUrl(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  return value;
}

/**
 * Prepare one messenger link for a number that is not a saved contact.
 * No contact row, no photo, no Swap mark, and no message is sent.
 */
export async function handleEarlySwap(request: Request, deps: EarlySwapDeps): Promise<Response> {
  const owner = await deps.owner();
  if (!owner.ok) return noStore({ error: owner.error }, owner.status);

  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > BODY_MAX) return refused();

  let raw = "";
  try {
    raw = await request.text();
  } catch {
    return refused();
  }
  const body = readBody(raw);
  if (!body) return refused();
  const address = lineSwapAddress(body.address, body.channel);
  if (!address) return noStore({ error: "No address for that." }, 400);

  try {
    const portfolio = await deps.portfolio(owner.id, body.cardId);
    if (!portfolio.ok) return noStore({ error: portfolio.error }, portfolio.status);
    const url = portfolioUrl(portfolio.url);
    if (!url) return noStore({ error: "Portfolio not found." }, 404);
    const text = portfolioText(url);
    const open = body.channel === "whatsapp" ? whatsappLink(address, text) : telegramLink(address, text);
    return noStore({ ok: true, open });
  } catch {
    console.error("[external-contacts] early-swap");
    return noStore({ error: "Could not prepare the link." }, 500);
  }
}

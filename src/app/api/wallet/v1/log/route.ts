import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_LINES = 10;

const KINDS: [RegExp, string][] = [
  [/unregist/i, "unregister"],
  [/regist/i, "register"],
  [/get pass|latest version/i, "pass"],
  [/serial/i, "serials"],
  [/update/i, "pass"],
];

/** Only the kind of request and the HTTP code. Apple's own text never reaches the log. */
function summary(line: string): string {
  const kind = KINDS.find(([pattern]) => pattern.test(line))?.[1] ?? "other";
  const code = /\b(?:response|status|code)\D{0,12}([1-5]\d\d)\b/i.exec(line)?.[1] ?? "none";
  return `${kind} ${code}`;
}

/** Wallet posts its own diagnostics. Each line is logged as kind and HTTP code. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { logs?: unknown } | null;
  const logs = Array.isArray(body?.logs) ? body.logs.filter((line): line is string => typeof line === "string") : [];
  for (const line of logs.slice(0, MAX_LINES)) console.info(`[wallet] apple log ${summary(line)}`);
  return new NextResponse(null, { status: 200, headers: { "Cache-Control": "no-store" } });
}

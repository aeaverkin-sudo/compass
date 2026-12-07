import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** New save-link emails are closed. Links already mailed with h= still open on /c/.../add. */
export async function POST() {
  return NextResponse.json(
    { error: "This way to add a card is closed. Open the card and use Connect." },
    { status: 410, headers: { "Cache-Control": "no-store" } },
  );
}

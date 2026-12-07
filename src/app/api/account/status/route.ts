import { NextResponse } from "next/server";
import { readyByteTotal, requireOwnerId } from "@/shared/services/attachment-api";
import { createAdminSupabaseClient } from "@/shared/lib/supabase/admin";
import { isAccountUser } from "@/shared/lib/registered-device";
import { sessionUser } from "@/shared/lib/supabase/session-user";
import { readEventPass } from "@/shared/services/event-pass-status";
import { readAccountStatus, type AccountProvider, type AccountStatus } from "@/shared/services/trial";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function providerOf(user: { is_anonymous?: boolean; email?: string | null; identities?: { provider?: string }[] | null }): AccountProvider {
  if (user.is_anonymous) return null;
  const providers = new Set((user.identities ?? []).map((identity) => identity.provider));
  if (providers.has("email")) return "email";
  if (providers.has("google")) return "google";
  if (providers.has("apple")) return "apple";
  if (user.email) return "email";
  return null;
}

export async function GET() {
  const owner = await requireOwnerId();
  if (!owner.ok) return NextResponse.json({ error: owner.error }, { status: owner.status });

  try {
    const clock = await readAccountStatus(owner.id);
    const user = await sessionUser();
    // The live session decides. `registered_at` can be missing when the sign-up write failed.
    const registered = clock.registered || Boolean(user && isAccountUser(user));
    let consentVersion: string | null = null;
    const admin = createAdminSupabaseClient();
    const { data: consent, error: consentError } = await admin
      .from("consents")
      .select("document_version")
      .eq("user_id", owner.id)
      .order("accepted_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!consentError && consent && typeof consent.document_version === "string") {
      consentVersion = consent.document_version;
    }

    let bytesUsed = 0;
    try {
      bytesUsed = await readyByteTotal(owner.id);
    } catch (storageError) {
      console.error("[account] storage", storageError);
    }

    let eventPass: AccountStatus["eventPass"] = null;
    if (!registered) {
      try {
        eventPass = await readEventPass(owner.id, {
          keepByTap: Boolean(user && !user.is_anonymous && user.email && user.email_confirmed_at),
          email: user?.email_confirmed_at ? user.email?.trim() || null : null,
          pendingEmail: user?.new_email?.trim() || (user?.email_confirmed_at ? null : user?.email?.trim() || null),
        });
      } catch (passError) {
        console.error("[account] event pass", passError);
      }
    }

    const status: AccountStatus = {
      ...clock,
      registered,
      ...(eventPass ? { frozen: false } : {}),
      email: user && !user.is_anonymous ? user.email ?? null : null,
      provider: user ? providerOf(user) : null,
      consentVersion,
      bytesUsed,
      eventPass,
      sharing: {
        analytics: user?.user_metadata?.sharing_analytics !== false,
        connections: user?.user_metadata?.sharing_connections !== false,
      },
    };
    return NextResponse.json(status, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[trial] status", error);
    return NextResponse.json({ error: "Could not read the account" }, { status: 500 });
  }
}

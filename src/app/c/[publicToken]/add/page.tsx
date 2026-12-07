import { notFound, redirect } from "next/navigation";
import { createAdminSupabaseClient } from "@/shared/lib/supabase/admin";
import { AddByEmail } from "./add-by-email";

export const dynamic = "force-dynamic";

const TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/;

type PageProps = {
  params: Promise<{ publicToken: string }>;
  searchParams: Promise<{ h?: string | string[]; k?: string | string[] }>;
};

/** An emailed add link keeps working. A bare address goes to Connect on /save. */
export default async function AddByEmailPage({ params, searchParams }: PageProps) {
  const { publicToken } = await params;
  if (!TOKEN_RE.test(publicToken)) notFound();

  const query = await searchParams;
  const hash = typeof query.h === "string" ? query.h : "";
  if (!hash) redirect(`/save/${encodeURIComponent(publicToken)}`);

  const card = await createAdminSupabaseClient()
    .from("cards")
    .select("display_name")
    .eq("public_token", publicToken)
    .maybeSingle();
  if (card.error) throw new Error(card.error.message);
  if (!card.data) notFound();

  const kind = query.k === "invite" ? "invite" : "magiclink";
  const name = ((card.data.display_name as string | null) ?? "").replace(/\s+/g, " ").trim() || "this card";
  return <AddByEmail token={publicToken} name={name} hash={hash} kind={kind} />;
}

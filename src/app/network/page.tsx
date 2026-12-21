import { NetworkScreen } from "./network-screen";

type PageProps = { searchParams: Promise<{ added?: string; shareBack?: string }> };

export default async function NetworkPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const added = typeof params.added === "string" ? params.added : null;
  const shareBack = typeof params.shareBack === "string" ? params.shareBack : null;
  return <NetworkScreen addedName={added} shareBackId={shareBack} />;
}

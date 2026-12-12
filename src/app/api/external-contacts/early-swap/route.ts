import { handleEarlySwap } from "@/features/contact-collect/early-swap-request";
import { readOwnedPortfolio } from "@/features/contact-collect/store";
import { publicOrigin } from "@/shared/lib/public-origin";
import { requireOwnerId } from "@/shared/services/attachment-api";
import { publicCardPath } from "@/shared/services/public-card-url";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A link for a number that is not saved yet. The contact, the photo, and the Swap mark stay untouched. */
export async function POST(request: Request) {
  const origin = publicOrigin(request);
  return handleEarlySwap(request, {
    owner: requireOwnerId,
    portfolio: async (ownerId, cardId) => {
      const portfolio = await readOwnedPortfolio(ownerId, cardId);
      if (!portfolio.ok) return portfolio;
      const url = `${origin}${publicCardPath({ publicToken: portfolio.publicToken, handle: portfolio.handle ?? undefined })}`;
      return { ok: true, url, name: portfolio.name };
    },
  });
}

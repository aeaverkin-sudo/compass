import { walletFakeState } from "./admin.mjs";

export async function requireOwnerId() {
  const owner = walletFakeState().owner;
  return owner ? { ok: true, id: owner } : { ok: false, status: 401 };
}

/** Where this opening of the add form came from. Same tab memory as the draft. */
let fromAccount = false;
let scrollTop = 0;
let handedToAccount = false;

export function rememberAddSlideFromAccount(top: number) {
  fromAccount = true;
  scrollTop = top;
  handedToAccount = false;
}

export function addSlideFromAccount() {
  return fromAccount;
}

/** Back to Account. The scroll stays until that screen reads it once. */
export function handAddSlideToAccount(): boolean {
  if (!fromAccount) return false;
  fromAccount = false;
  handedToAccount = true;
  return true;
}

/** The form closed without going back to Account. A handed return is left for Account. */
export function dropAddSlideOrigin() {
  fromAccount = false;
  if (handedToAccount) return;
  scrollTop = 0;
}

export function takeAccountReturnScroll(): number | null {
  if (!handedToAccount) return null;
  const top = scrollTop;
  scrollTop = 0;
  handedToAccount = false;
  return top;
}

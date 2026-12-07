export type HomeGate = {
  hydrated: boolean;
  /** `sessionChecked()`: the check on this page load has an answer. */
  checked: boolean;
  /** `accountAccess()` at render time. */
  inside: boolean;
};

/** The installed app. A browser tab is never this, so the public address can stay on the landing. */
export function isInstalledApp() {
  const nav = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia("(display-mode: standalone)").matches || nav.standalone === true;
}

/**
 * Where `/` sends the person once the session check is done. Inside goes to Main;
 * everyone else gets the landing, whose button opens Sign up. The cards are not
 * awaited, so a phone without a session never sits on a blank screen.
 * Null means keep waiting.
 */
export function homeEntryHref(gate: HomeGate): string | null {
  if (!gate.hydrated || !gate.checked) return null;
  return gate.inside ? "/main" : "/create";
}

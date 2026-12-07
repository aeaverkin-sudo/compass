"use client";

import { useSyncExternalStore } from "react";
import {
  accountAccess,
  getRegistrationRequired,
  getSessionBootstrapReady,
  sessionChecked,
  subscribeSessionBootstrap,
} from "@/shared/lib/session-bootstrap";

/** True once the first Supabase auth check has finished. */
export function useSessionBootstrap() {
  return useSyncExternalStore(
    subscribeSessionBootstrap,
    getSessionBootstrapReady,
    () => false,
  );
}

/** True when this device had a registered account and the session is gone. */
export function useRegistrationRequired() {
  return useSyncExternalStore(subscribeSessionBootstrap, getRegistrationRequired, () => false);
}

/** True once this page load's session check has an answer. A camera card alone never sets it. */
export function useSessionChecked() {
  return useSyncExternalStore(subscribeSessionBootstrap, sessionChecked, () => false);
}

/** True when the working screens may open. See `accountAccess`. */
export function useAccountAccess() {
  return useSyncExternalStore(subscribeSessionBootstrap, accountAccess, () => false);
}

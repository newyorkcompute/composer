import { useSyncExternalStore } from "react";

import { errorMessage } from "@/lib/ipc-error-message";
import type { SpliceStatus } from "../../shared/splice";

interface SpliceConnection {
  /** Null until Composer has looked. */
  connected: boolean | null;
  /** While the person signs in, in their browser. */
  connecting: boolean;
  error: string | null;
}

const UNKNOWN: SpliceConnection = { connected: null, connecting: false, error: null };

/** Shared, because the person can connect in the chat and in the Splice tab. */
let connection = UNKNOWN;
let wasCancelled = false;
const listeners = new Set<() => void>();

function publish(change: Partial<SpliceConnection>): void {
  connection = { ...connection, ...change };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && !connection.connecting) connection = UNKNOWN;
  };
}

export const useSpliceConnection = (): SpliceConnection =>
  useSyncExternalStore(subscribe, () => connection);

export async function refreshSpliceConnection(): Promise<SpliceStatus> {
  try {
    const status = await window.composer.splice.status();
    publish({ connected: status.connected });
    return status;
  } catch (cause) {
    publish({ connected: false, error: errorMessage(cause, "Could not read the Splice sign-in.") });
    throw cause;
  }
}

/** Opens the browser, and ends once the person signed in or gave up. */
export async function connectSplice(): Promise<void> {
  wasCancelled = false;
  publish({ connecting: true, error: null });
  try {
    const { connected } = await window.composer.splice.connect();
    publish({ connected, connecting: false });
  } catch (cause) {
    publish({
      connecting: false,
      error: wasCancelled ? null : errorMessage(cause, "Could not connect to Splice."),
    });
  }
}

export function cancelSpliceConnect(): void {
  wasCancelled = true;
  void window.composer.splice.cancelConnect();
}

export async function disconnectSplice(): Promise<void> {
  const { connected } = await window.composer.splice.disconnect();
  publish({ connected });
}

export const clearSpliceError = (): void => publish({ error: null });

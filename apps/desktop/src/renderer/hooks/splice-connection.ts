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
/** Goes up whenever the person connects or disconnects. */
let changes = 0;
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
  const readAt = changes;
  try {
    const status = await window.composer.splice.status();
    // Connecting or disconnecting in the meantime made this answer an old one.
    if (readAt !== changes) return refreshSpliceConnection();
    publish({ connected: status.connected, error: null });
    return status;
  } catch (cause) {
    if (readAt === changes) {
      publish({ connected: false, error: errorMessage(cause, "Could not read the Splice sign-in.") });
    }
    throw cause;
  }
}

/** Opens the browser, and ends once the person signed in or gave up. Says whether they did. */
export async function connectSplice(): Promise<boolean> {
  wasCancelled = false;
  publish({ connecting: true, error: null });
  try {
    const { connected } = await window.composer.splice.connect();
    changes += 1;
    publish({ connected, connecting: false });
    return connected;
  } catch (cause) {
    publish({
      connecting: false,
      error: wasCancelled ? null : errorMessage(cause, "Could not connect to Splice."),
    });
    return false;
  }
}

export function cancelSpliceConnect(): void {
  wasCancelled = true;
  void window.composer.splice.cancelConnect();
}

export async function disconnectSplice(): Promise<void> {
  const { connected } = await window.composer.splice.disconnect();
  changes += 1;
  publish({ connected });
}

export const clearSpliceError = (): void => publish({ error: null });

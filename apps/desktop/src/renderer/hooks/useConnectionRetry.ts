import { useCallback, useEffect, useEffectEvent, useState } from "react";
import type { ChatStatus, UIMessage } from "ai";

import { useIsOnline } from "@/hooks/useIsOnline";
import { canResumeUnasked } from "@/lib/agent/chat-retry";
import { ChatConnectionError } from "@/lib/agent/ipc-transport";

/** The pause before each try. Without a network, it starts once that is back. */
export const RETRY_DELAYS_MS: readonly number[] = [2_000, 5_000, 15_000];

/**
 * - `offline`: there is no network, but no reply waits for it.
 * - `waiting`: a failed reply goes on once the network is back.
 * - `retrying`: a failed reply is being tried again, or will be in a moment.
 */
export type ChatConnection = "ok" | "offline" | "waiting" | "retrying";

/** Goes on with a reply that lost its connection, where that repeats nothing. */
export function useConnectionRetry({
  error,
  messages,
  status,
  isBusy,
  isRequestUnchanged,
  resume,
  tries,
  setTries,
}: {
  error: Error | undefined;
  messages: readonly UIMessage[];
  status: ChatStatus;
  isBusy: boolean;
  /** False once going on could mean something else than what the user asked. */
  isRequestUnchanged: boolean;
  resume: () => void;
} & RetryCount): ChatConnection {
  const isOnline = useIsOnline();
  const willRetry =
    !isBusy &&
    error instanceof ChatConnectionError &&
    tries < RETRY_DELAYS_MS.length &&
    isRequestUnchanged &&
    canResumeUnasked(messages);

  const retry = useEffectEvent(() => {
    setTries(tries + 1);
    resume();
  });
  useEffect(() => {
    if (!willRetry || !isOnline) return;
    const timer = window.setTimeout(retry, RETRY_DELAYS_MS[tries]);
    return () => window.clearTimeout(timer);
  }, [willRetry, isOnline, tries]);

  if (!isOnline) return willRetry ? "waiting" : "offline";
  const isTrying = isBusy && status === "submitted" && tries > 0;
  return willRetry || isTrying ? "retrying" : "ok";
}

interface RetryCount {
  /** How often the current reply was tried again since its last complete step. */
  tries: number;
  setTries: (tries: number) => void;
}

export function useRetryCount(): RetryCount & { resetTries: () => void } {
  const [tries, setTries] = useState(0);
  const resetTries = useCallback(() => setTries(0), []);
  // What failed on one network can work on the next.
  useEffect(() => {
    window.addEventListener("offline", resetTries);
    return () => window.removeEventListener("offline", resetTries);
  }, [resetTries]);
  return { tries, setTries, resetTries };
}

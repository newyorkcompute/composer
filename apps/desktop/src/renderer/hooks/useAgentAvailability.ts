"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { ChatProviderId } from "../../shared/chat-provider";

export type AgentAvailabilityState =
  | { status: "loading" }
  | { status: "configured" }
  | { status: "unconfigured"; providerId: ChatProviderId | null }
  | { status: "error"; message: string };

export function useAgentAvailability(refreshToken = 0) {
  const [availability, setAvailability] = useState<AgentAvailabilityState>({
    status: "loading",
  });
  const requestIdRef = useRef(0);

  const refresh = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setAvailability({ status: "loading" });
    try {
      const status = await window.composer.agent.status();
      if (requestId !== requestIdRef.current) {
        return;
      }
      setAvailability(
        status.configured
          ? { status: "configured" }
          : { status: "unconfigured", providerId: status.providerId },
      );
    } catch (error) {
      if (requestId !== requestIdRef.current) {
        return;
      }
      setAvailability({
        status: "error",
        message:
          error instanceof Error
            ? error.message
            : "Could not check Composer agent availability.",
      });
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- asks the main process, and shows that it is loading
    void refresh();
  }, [refresh, refreshToken]);

  return { availability, refresh };
}

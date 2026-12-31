"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { AgentStatus } from "../../shared/agent-chat";
import type { ChatModelChoice, ChatProviderId } from "@composer/assistant/chat-models";

export type AgentAvailabilityState =
  | { status: "loading" }
  | { status: "configured" }
  /** The chosen model has no key, but another one does. */
  | { status: "unconfigured"; providerId: ChatProviderId }
  /** Nothing can answer until the user signs in or adds a key. */
  | { status: "not-set-up" }
  | { status: "error"; message: string };

function toAvailability(status: AgentStatus): AgentAvailabilityState {
  if (status.configured) return { status: "configured" };
  return status.providerId && status.providers.some(({ configured }) => configured)
    ? { status: "unconfigured", providerId: status.providerId }
    : { status: "not-set-up" };
}

export function useAgentAvailability(refreshToken: string | number = 0) {
  const [availability, setAvailability] = useState<AgentAvailabilityState>({
    status: "loading",
  });
  /** The last one that loaded, so the model picker stays put while it is checked again. */
  const [agentStatus, setAgentStatus] = useState<AgentStatus | null>(null);
  const [selectError, setSelectError] = useState<string | null>(null);
  const requestIdRef = useRef(0);
  const selectionsRunningRef = useRef(0);

  const refresh = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    // What is known stays while it is checked again, so working chat stays usable.
    setAvailability((current) => (current.status === "error" ? { status: "loading" } : current));
    try {
      const status = await window.composer.agent.status();
      if (requestId !== requestIdRef.current) {
        return;
      }
      setAgentStatus(status);
      setAvailability(toAvailability(status));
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

  const selectModel = useCallback(async (choice: ChatModelChoice) => {
    const requestId = ++requestIdRef.current;
    setSelectError(null);
    selectionsRunningRef.current += 1;
    try {
      const status = await window.composer.settings.setChatModel(choice);
      selectionsRunningRef.current -= 1;
      if (requestId !== requestIdRef.current) return;
      setAgentStatus(status);
      setAvailability(toAvailability(status));
    } catch {
      selectionsRunningRef.current -= 1;
      if (requestId !== requestIdRef.current) return;
      setSelectError("Could not change the chat model.");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- asks the main process, and shows that it is loading
    void refresh();
  }, [refresh, refreshToken]);

  // Another window can have changed the model or a key. A choice being saved here is newer than that.
  useEffect(() => {
    const checkAgain = () => {
      if (selectionsRunningRef.current === 0) void refresh();
    };
    window.addEventListener("focus", checkAgain);
    return () => window.removeEventListener("focus", checkAgain);
  }, [refresh]);

  return { availability, agentStatus, selectError, refresh, selectModel };
}

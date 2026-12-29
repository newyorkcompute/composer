"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { AgentStatus } from "../../shared/agent-chat";
import type { ChatModelChoice, ChatSourceId } from "@composer/assistant/chat-models";

export type AgentAvailabilityState =
  | { status: "loading" }
  | { status: "configured" }
  | { status: "unconfigured"; providerId: ChatSourceId | null }
  | { status: "error"; message: string };

function toAvailability(status: AgentStatus): AgentAvailabilityState {
  return status.configured
    ? { status: "configured" }
    : { status: "unconfigured", providerId: status.providerId };
}

export function useAgentAvailability(refreshToken: string | number = 0) {
  const [availability, setAvailability] = useState<AgentAvailabilityState>({
    status: "loading",
  });
  /** The last one that loaded, so the model picker stays put while it is checked again. */
  const [agentStatus, setAgentStatus] = useState<AgentStatus | null>(null);
  const [selectError, setSelectError] = useState<string | null>(null);
  const requestIdRef = useRef(0);

  const refresh = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    // Chat that works stays usable while it is checked again.
    setAvailability((current) =>
      current.status === "configured" ? current : { status: "loading" },
    );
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
    try {
      const status = await window.composer.settings.setChatModel(choice);
      // What was asked meanwhile may have been answered before this was saved.
      if (requestId !== requestIdRef.current) return void refresh();
      setAgentStatus(status);
      setAvailability(toAvailability(status));
    } catch {
      if (requestId !== requestIdRef.current) return;
      setSelectError("Could not change the chat model.");
    }
  }, [refresh]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- asks the main process, and shows that it is loading
    void refresh();
  }, [refresh, refreshToken]);

  useEffect(() => window.composer.chatGpt.onChange(() => void refresh()), [refresh]);

  return { availability, agentStatus, selectError, refresh, selectModel };
}

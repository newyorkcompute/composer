"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { AgentStatus } from "../../shared/agent-chat";
import { CHATGPT_PLAN, type ChatModelChoice, type ChatSourceId } from "@composer/assistant/chat-models";

export type AgentAvailabilityState =
  | { status: "loading" }
  | { status: "configured" }
  /** The chosen model can't answer, but another one can. */
  | { status: "unconfigured"; providerId: ChatSourceId }
  /** Nothing can answer until the user signs in or adds a key. */
  | { status: "not-set-up" }
  | { status: "error"; message: string };

function toAvailability(status: AgentStatus): AgentAvailabilityState {
  if (status.configured) return { status: "configured" };
  const canAnother = status.paysWithCredits || status.providers.some(({ configured }) => configured);
  return status.providerId && canAnother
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
  const selectIdRef = useRef(0);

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
    const selectId = ++selectIdRef.current;
    setSelectError(null);
    try {
      const status = await window.composer.settings.setChatModel(choice);
      // What was asked meanwhile may have been answered before this was saved.
      if (requestId !== requestIdRef.current) return void refresh();
      setAgentStatus(status);
      setAvailability(toAvailability(status));
    } catch {
      // Checking again meanwhile doesn't make this choice work, only another choice replaces it.
      if (selectId !== selectIdRef.current) return;
      setSelectError("Could not change the chat model.");
      // This choice may have kept a check from being shown.
      await refresh();
    }
  }, [refresh]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- asks the main process, and shows that it is loading
    void refresh();
  }, [refresh, refreshToken]);

  useEffect(() => window.composer.chatGpt.onChange(() => void refresh()), [refresh]);

  const usesPlan = agentStatus?.providerId === CHATGPT_PLAN && agentStatus.configured;
  return { availability, agentStatus, usesPlan, selectError, refresh, selectModel };
}

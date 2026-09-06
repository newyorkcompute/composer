"use client";

import { useCallback, useLayoutEffect, useState } from "react";
import type { UIMessage } from "ai";

import {
  useCompositionPlanEditorState,
  type ExternalPlanOpenRequest,
  type PlanEditorMountResult,
  type PlanEditorMountSource,
} from "@/hooks/useCompositionPlanEditorState";

export interface UseChatPanelPlanEditorOptions {
  messages: readonly UIMessage[];
  persistenceKey: string;
  planOpenRequest?: ExternalPlanOpenRequest | null;
  onPlanOpenRequestHandled?: () => void;
}

export interface UseChatPanelPlanEditorResult {
  mountedPlanSource: PlanEditorMountSource | null;
  planUnsupportedMessage: string | null;
  hasUnopenedChatDraft: boolean;
  canUseLatestChatDraft: (
    mountedSource: PlanEditorMountSource | null,
  ) => boolean;
  handleClosePlanEditor: () => void;
  handleOpenAvailableChatDraft: () => void;
  handleUseLatestChatDraft: () => void;
}

function applyPlanMountResult(
  result: PlanEditorMountResult,
  setMountedPlanSource: (source: PlanEditorMountSource | null) => void,
  setPlanUnsupportedMessage: (message: string | null) => void,
): void {
  if (result.ok) {
    setMountedPlanSource(result.source);
    setPlanUnsupportedMessage(null);
  } else {
    setMountedPlanSource(null);
    setPlanUnsupportedMessage(result.unsupportedMessage);
  }
}

export function useChatPanelPlanEditor(
  options: UseChatPanelPlanEditorOptions,
): UseChatPanelPlanEditorResult {
  const [mountedPlanSource, setMountedPlanSource] =
    useState<PlanEditorMountSource | null>(null);
  const [planUnsupportedMessage, setPlanUnsupportedMessage] = useState<
    string | null
  >(null);

  const {
    hasUnopenedChatDraft,
    canUseLatestChatDraft,
    createMountSourceFromLatestDraft,
    createMountSourceFromClipRequest,
  } = useCompositionPlanEditorState({ messages: options.messages });

  useLayoutEffect(() => {
    setMountedPlanSource(null);
    setPlanUnsupportedMessage(null);
  }, [options.persistenceKey]);

  useLayoutEffect(() => {
    if (!options.planOpenRequest) return;
    const result = createMountSourceFromClipRequest(options.planOpenRequest);
    applyPlanMountResult(result, setMountedPlanSource, setPlanUnsupportedMessage);
    options.onPlanOpenRequestHandled?.();
  }, [
    createMountSourceFromClipRequest,
    options.onPlanOpenRequestHandled,
    options.planOpenRequest,
  ]);

  const handleClosePlanEditor = useCallback(() => {
    setMountedPlanSource(null);
    setPlanUnsupportedMessage(null);
  }, []);

  const handleOpenAvailableChatDraft = useCallback(() => {
    const result = createMountSourceFromLatestDraft();
    if (!result) return;
    applyPlanMountResult(result, setMountedPlanSource, setPlanUnsupportedMessage);
  }, [createMountSourceFromLatestDraft]);

  const handleUseLatestChatDraft = useCallback(() => {
    const result = createMountSourceFromLatestDraft();
    if (!result) return;
    applyPlanMountResult(result, setMountedPlanSource, setPlanUnsupportedMessage);
  }, [createMountSourceFromLatestDraft]);

  return {
    mountedPlanSource,
    planUnsupportedMessage,
    hasUnopenedChatDraft,
    canUseLatestChatDraft,
    handleClosePlanEditor,
    handleOpenAvailableChatDraft,
    handleUseLatestChatDraft,
  };
}

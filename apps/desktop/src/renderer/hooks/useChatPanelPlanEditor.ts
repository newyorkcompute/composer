"use client";

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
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
  canOpenAvailableChatDraft: boolean;
  canUseLatestChatDraft: (
    mountedSource: PlanEditorMountSource | null,
  ) => boolean;
  handleClosePlanEditor: () => void;
  handleDismissUnsupportedMessage: () => void;
  handleOpenAvailableChatDraft: () => void;
  handleUseLatestChatDraft: () => void;
}

function applySuccessfulMount(
  source: PlanEditorMountSource,
  setMountedPlanSource: (source: PlanEditorMountSource | null) => void,
  setPlanUnsupportedMessage: (message: string | null) => void,
): void {
  setMountedPlanSource(source);
  setPlanUnsupportedMessage(null);
}

function applyUnsupportedMount(
  unsupportedMessage: string,
  setPlanUnsupportedMessage: (message: string | null) => void,
): void {
  setPlanUnsupportedMessage(unsupportedMessage);
}

function applyPlanMountResult(
  result: PlanEditorMountResult,
  setMountedPlanSource: (source: PlanEditorMountSource | null) => void,
  setPlanUnsupportedMessage: (message: string | null) => void,
): void {
  if (result.ok) {
    applySuccessfulMount(result.source, setMountedPlanSource, setPlanUnsupportedMessage);
  } else {
    applyUnsupportedMount(result.unsupportedMessage, setPlanUnsupportedMessage);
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
  const handledPlanOpenRequestRef = useRef<string | null>(null);

  const {
    hasUnopenedChatDraft,
    canUseLatestChatDraft,
    createMountSourceFromLatestDraft,
    createMountSourceFromClipRequest,
  } = useCompositionPlanEditorState({ messages: options.messages });

  useLayoutEffect(() => {
    setMountedPlanSource(null);
    setPlanUnsupportedMessage(null);
    handledPlanOpenRequestRef.current = null;
  }, [options.persistenceKey]);

  useLayoutEffect(() => {
    if (!options.planOpenRequest) {
      handledPlanOpenRequestRef.current = null;
      return;
    }
    const requestKey = options.planOpenRequest.clipId;
    if (handledPlanOpenRequestRef.current === requestKey) {
      return;
    }
    handledPlanOpenRequestRef.current = requestKey;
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

  const handleDismissUnsupportedMessage = useCallback(() => {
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

  const latestDraftMount = useMemo(
    () => createMountSourceFromLatestDraft(),
    [createMountSourceFromLatestDraft],
  );
  const canOpenAvailableChatDraft =
    hasUnopenedChatDraft &&
    mountedPlanSource == null &&
    (!planUnsupportedMessage || latestDraftMount?.ok === true);

  return {
    mountedPlanSource,
    planUnsupportedMessage,
    hasUnopenedChatDraft,
    canOpenAvailableChatDraft,
    canUseLatestChatDraft,
    handleClosePlanEditor,
    handleDismissUnsupportedMessage,
    handleOpenAvailableChatDraft,
    handleUseLatestChatDraft,
  };
}

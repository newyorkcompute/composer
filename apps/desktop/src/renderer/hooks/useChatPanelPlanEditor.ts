"use client";

import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
} from "react";
import type { UIMessage } from "ai";

import {
  useCompositionPlanEditorState,
  type ExternalPlanOpenRequest,
  type PlanEditorMountResult,
  type PlanEditorMountSource,
} from "@/hooks/useCompositionPlanEditorState";
import {
  applyPlanMountResultWithPolicy,
  emptyPlanEditorMountState,
  type PlanEditorMountIntent,
  type PlanEditorMountState,
} from "./plan-editor-mount-policy";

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

type PlanEditorMountAction =
  | { type: "reset" }
  | { type: "close" }
  | { type: "dismiss-unsupported" }
  | {
      type: "apply-mount";
      intent: PlanEditorMountIntent;
      result: PlanEditorMountResult;
    };

function planEditorMountReducer(
  state: PlanEditorMountState,
  action: PlanEditorMountAction,
): PlanEditorMountState {
  switch (action.type) {
    case "reset":
    case "close":
      return emptyPlanEditorMountState;
    case "dismiss-unsupported":
      return { ...state, planUnsupportedMessage: null };
    case "apply-mount":
      return applyPlanMountResultWithPolicy(state, action.intent, action.result);
    default:
      return state;
  }
}

export function useChatPanelPlanEditor(
  options: UseChatPanelPlanEditorOptions,
): UseChatPanelPlanEditorResult {
  const [mountState, dispatchMount] = useReducer(
    planEditorMountReducer,
    emptyPlanEditorMountState,
  );
  const handledPlanOpenRequestRef = useRef<string | null>(null);

  const {
    hasUnopenedChatDraft,
    canUseLatestChatDraft,
    createMountSourceFromLatestDraft,
    createMountSourceFromClipRequest,
  } = useCompositionPlanEditorState({ messages: options.messages });

  useLayoutEffect(() => {
    dispatchMount({ type: "reset" });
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
    dispatchMount({
      type: "apply-mount",
      intent: "open-clip-request",
      result,
    });
    options.onPlanOpenRequestHandled?.();
  }, [
    createMountSourceFromClipRequest,
    options.onPlanOpenRequestHandled,
    options.planOpenRequest,
  ]);

  const handleClosePlanEditor = useCallback(() => {
    dispatchMount({ type: "close" });
  }, []);

  const handleDismissUnsupportedMessage = useCallback(() => {
    dispatchMount({ type: "dismiss-unsupported" });
  }, []);

  const handleOpenAvailableChatDraft = useCallback(() => {
    const result = createMountSourceFromLatestDraft();
    if (!result) return;
    dispatchMount({
      type: "apply-mount",
      intent: "open-chat-draft",
      result,
    });
  }, [createMountSourceFromLatestDraft]);

  const handleUseLatestChatDraft = useCallback(() => {
    const result = createMountSourceFromLatestDraft();
    if (!result) return;
    dispatchMount({
      type: "apply-mount",
      intent: "use-latest-chat-draft",
      result,
    });
  }, [createMountSourceFromLatestDraft]);

  const latestDraftMount = useMemo(
    () => createMountSourceFromLatestDraft(),
    [createMountSourceFromLatestDraft],
  );
  const canOpenAvailableChatDraft =
    hasUnopenedChatDraft &&
    mountState.mountedPlanSource == null &&
    (!mountState.planUnsupportedMessage || latestDraftMount?.ok === true);

  return {
    mountedPlanSource: mountState.mountedPlanSource,
    planUnsupportedMessage: mountState.planUnsupportedMessage,
    hasUnopenedChatDraft,
    canOpenAvailableChatDraft,
    canUseLatestChatDraft,
    handleClosePlanEditor,
    handleDismissUnsupportedMessage,
    handleOpenAvailableChatDraft,
    handleUseLatestChatDraft,
  };
}

"use client";

import { useCallback, useMemo } from "react";
import type { UIMessage } from "ai";

import type { CompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import {
  createEditorSession,
  extractLatestDraftCompositionPlan,
  getUnsupportedPlanMessage,
  type CompositionPlanEditorSession,
  type CompositionPlanEditorSourceKind,
  type DraftPlanSource,
} from "@composer/desktop/shared/composition-plan-editor-model";

export interface ExternalPlanOpenRequest {
  clipId: string;
  plan: CompositionPlan;
}

export interface PlanEditorMountSource {
  sourceKey: string;
  sourceKind: CompositionPlanEditorSourceKind;
  plan: CompositionPlan;
}

export interface UseCompositionPlanEditorStateOptions {
  messages: readonly UIMessage[];
}

export interface UseCompositionPlanEditorStateResult {
  latestChatDraft: DraftPlanSource | null;
  hasUnopenedChatDraft: boolean;
  canUseLatestChatDraft: (
    mountedSource: PlanEditorMountSource | null,
  ) => boolean;
  createMountSourceFromLatestDraft: () => PlanEditorMountSource | null;
  createMountSourceFromClipRequest: (
    request: ExternalPlanOpenRequest,
  ) => PlanEditorMountSource | null;
  createMountSourceFromPlan: (
    sourceKey: string,
    sourceKind: CompositionPlanEditorSourceKind,
    plan: CompositionPlan,
  ) => PlanEditorMountSource | null;
}

export function useCompositionPlanEditorState(
  options: UseCompositionPlanEditorStateOptions,
): UseCompositionPlanEditorStateResult {
  const latestChatDraft = useMemo(
    () => extractLatestDraftCompositionPlan(options.messages),
    [options.messages],
  );

  const createMountSourceFromPlan = useCallback(
    (
      sourceKey: string,
      sourceKind: CompositionPlanEditorSourceKind,
      plan: CompositionPlan,
    ): PlanEditorMountSource | null => {
      const unsupported = getUnsupportedPlanMessage(plan);
      if (unsupported) {
        return null;
      }
      return { sourceKey, sourceKind, plan };
    },
    [],
  );

  const createMountSourceFromLatestDraft = useCallback((): PlanEditorMountSource | null => {
    if (!latestChatDraft) return null;
    return createMountSourceFromPlan(
      latestChatDraft.sourceKey,
      "chat-draft",
      latestChatDraft.plan,
    );
  }, [createMountSourceFromPlan, latestChatDraft]);

  const createMountSourceFromClipRequest = useCallback(
    (request: ExternalPlanOpenRequest): PlanEditorMountSource | null =>
      createMountSourceFromPlan(
        `clip:${request.clipId}`,
        "clip-plan",
        request.plan,
      ),
    [createMountSourceFromPlan],
  );

  const hasUnopenedChatDraft = latestChatDraft != null;

  const canUseLatestChatDraft = useCallback(
    (mountedSource: PlanEditorMountSource | null): boolean =>
      latestChatDraft != null &&
      (mountedSource == null ||
        mountedSource.sourceKind === "clip-plan" ||
        mountedSource.sourceKey !== latestChatDraft.sourceKey),
    [latestChatDraft],
  );

  return {
    latestChatDraft,
    hasUnopenedChatDraft,
    canUseLatestChatDraft,
    createMountSourceFromLatestDraft,
    createMountSourceFromClipRequest,
    createMountSourceFromPlan,
  };
}

export function createInitialEditorSession(
  source: PlanEditorMountSource,
): CompositionPlanEditorSession {
  return createEditorSession({
    sourceKey: source.sourceKey,
    sourceKind: source.sourceKind,
    plan: source.plan,
  });
}

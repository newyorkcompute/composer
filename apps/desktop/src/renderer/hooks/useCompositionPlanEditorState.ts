"use client";

import { useCallback, useMemo } from "react";
import type { UIMessage } from "ai";

import type { CompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import {
  createEditorSession,
  extractLatestDraftCompositionPlan,
  resolvePlanEditorMount,
  type CompositionPlanEditorSession,
  type CompositionPlanEditorSourceKind,
  type DraftPlanSource,
  type PlanEditorMountResult,
  type PlanEditorMountSource,
} from "@composer/desktop/shared/composition-plan-editor-model";

export type {
  PlanEditorMountResult,
  PlanEditorMountSource,
} from "@composer/desktop/shared/composition-plan-editor-model";

export interface ExternalPlanOpenRequest {
  clipId: string;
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
  createMountSourceFromLatestDraft: () => PlanEditorMountResult | null;
  createMountSourceFromClipRequest: (
    request: ExternalPlanOpenRequest,
  ) => PlanEditorMountResult;
  createMountSourceFromPlan: (
    sourceKey: string,
    sourceKind: CompositionPlanEditorSourceKind,
    plan: CompositionPlan,
  ) => PlanEditorMountResult;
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
    ): PlanEditorMountResult =>
      resolvePlanEditorMount(sourceKey, sourceKind, plan),
    [],
  );

  const createMountSourceFromLatestDraft =
    useCallback((): PlanEditorMountResult | null => {
      if (!latestChatDraft) return null;
      return createMountSourceFromPlan(
        latestChatDraft.sourceKey,
        "chat-draft",
        latestChatDraft.plan,
      );
    }, [createMountSourceFromPlan, latestChatDraft]);

  const createMountSourceFromClipRequest = useCallback(
    (request: ExternalPlanOpenRequest): PlanEditorMountResult =>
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

"use client";

import { useCallback, useReducer } from "react";

import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import {
  compositionPlanEditorReducer,
  type CompositionPlanEditorAction,
} from "@composer/desktop/shared/composition-plan-editor-model";
import {
  createInitialEditorSession,
  type PlanEditorMountSource,
} from "@/hooks/useCompositionPlanEditorState";
import type { CompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import type { Project } from "@/lib/project";
import { CompositionPlanEditor } from "./CompositionPlanEditor";

export interface CompositionPlanEditorSessionHostProps {
  source: PlanEditorMountSource;
  project: Project;
  projectGeneration: number;
  audioTarget?: AudioGenerationTarget | null;
  toolDeps: ChatToolDeps;
  onClose: () => void;
  canUseLatestChatDraft?: boolean;
  onUseLatestChatDraft?: () => void;
  composerBusy?: boolean;
  previewActive?: boolean;
}

export function CompositionPlanEditorSessionHost({
  source,
  project,
  projectGeneration,
  audioTarget,
  toolDeps,
  onClose,
  canUseLatestChatDraft,
  onUseLatestChatDraft,
  composerBusy,
  previewActive,
}: CompositionPlanEditorSessionHostProps) {
  const [session, dispatch] = useReducer(
    compositionPlanEditorReducer,
    source,
    (mountSource) => createInitialEditorSession(mountSource),
  );

  const handleProviderSuggestionApplied = useCallback(
    (plan: CompositionPlan) => {
      dispatch({ type: "replaceFromPlan", plan });
    },
    [],
  );

  const handleDispatch = useCallback((action: CompositionPlanEditorAction) => {
    dispatch(action);
  }, []);

  return (
    <CompositionPlanEditor
      session={session}
      project={project}
      projectGeneration={projectGeneration}
      audioTarget={audioTarget}
      toolDeps={toolDeps}
      dispatch={handleDispatch}
      onClose={onClose}
      canUseLatestChatDraft={canUseLatestChatDraft}
      onUseLatestChatDraft={onUseLatestChatDraft}
      onProviderSuggestionApplied={handleProviderSuggestionApplied}
      composerBusy={composerBusy}
      previewActive={previewActive}
    />
  );
}

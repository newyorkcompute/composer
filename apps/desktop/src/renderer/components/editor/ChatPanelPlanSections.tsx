"use client";

import { Button } from "@/components/ui/button";
import type { Project } from "@/lib/project";
import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import type { PlanEditorMountSource } from "@/hooks/useCompositionPlanEditorState";
import { CompositionPlanEditorSessionHost } from "./CompositionPlanEditorSessionHost";

interface ChatPanelPlanSectionsProps {
  canOpenAvailableChatDraft: boolean;
  planUnsupportedMessage: string | null;
  mountedPlanSource: PlanEditorMountSource | null;
  persistenceKey: string;
  storeProject: Project;
  projectGeneration: number;
  audioTarget: AudioGenerationTarget | null;
  planToolDeps: Parameters<
    typeof CompositionPlanEditorSessionHost
  >[0]["toolDeps"];
  isBusy: boolean;
  previewActive: boolean;
  canUseLatestChatDraft: boolean;
  onOpenAvailableChatDraft: () => void;
  onDismissUnsupportedMessage: () => void;
  onClosePlanEditor: () => void;
  onUseLatestChatDraft: () => void;
}

export function ChatPanelPlanSections({
  canOpenAvailableChatDraft,
  planUnsupportedMessage,
  mountedPlanSource,
  persistenceKey,
  storeProject,
  projectGeneration,
  audioTarget,
  planToolDeps,
  isBusy,
  previewActive,
  canUseLatestChatDraft,
  onOpenAvailableChatDraft,
  onDismissUnsupportedMessage,
  onClosePlanEditor,
  onUseLatestChatDraft,
}: ChatPanelPlanSectionsProps) {
  return (
    <>
      {canOpenAvailableChatDraft && (
        <section className="editor-plan-draft-card" aria-label="Available composition plan">
          <p>A composition plan draft is available from chat.</p>
          <Button type="button" size="sm" variant="secondary" onClick={onOpenAvailableChatDraft}>
            Open composition plan
          </Button>
        </section>
      )}

      {planUnsupportedMessage && !mountedPlanSource && (
        <section
          className="editor-plan-editor"
          aria-label="Composition plan unsupported"
        >
          <p className="editor-plan-unsupported">{planUnsupportedMessage}</p>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={onDismissUnsupportedMessage}
          >
            Dismiss
          </Button>
        </section>
      )}

      {mountedPlanSource && (
        <>
          {planUnsupportedMessage && (
            <section
              className="editor-plan-unsupported-banner"
              aria-label="Composition plan unsupported"
            >
              <p className="editor-plan-unsupported">{planUnsupportedMessage}</p>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={onDismissUnsupportedMessage}
              >
                Dismiss
              </Button>
            </section>
          )}
          <CompositionPlanEditorSessionHost
            key={`${persistenceKey}:${mountedPlanSource.sourceKey}:${mountedPlanSource.sourceKind}`}
            source={mountedPlanSource}
            project={storeProject}
            projectGeneration={projectGeneration}
            audioTarget={audioTarget}
            toolDeps={planToolDeps}
            onClose={onClosePlanEditor}
            canUseLatestChatDraft={canUseLatestChatDraft}
            onUseLatestChatDraft={onUseLatestChatDraft}
            composerBusy={isBusy}
            previewActive={previewActive}
          />
        </>
      )}
    </>
  );
}

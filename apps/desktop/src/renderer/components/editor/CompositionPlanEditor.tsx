"use client";

import { barBeats, timeSignatureLabel } from "@composer/desktop/shared/time-signature";
import { useMemo, useState } from "react";

import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import type { CompositionPlanOperationContext } from "@/hooks/useCompositionPlanGeneration";
import {
  estimateBarsFromDurationMs,
  exceedsPlacementBars,
  getPlanTotalDurationMs,
  toCompositionPlan,
  validateEditorPlan,
  validateGenerationOnlyPlan,
  type CompositionPlanEditorAction,
  type CompositionPlanEditorSession,
} from "@composer/desktop/shared/composition-plan-editor-model";
import type { CompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import type { Project } from "@/lib/project";
import { CompositionPlanChunkEditor } from "./CompositionPlanChunkEditor";
import { CompositionPlanEditorAlerts } from "./CompositionPlanEditorAlerts";
import { CompositionPlanEditorFooter } from "./CompositionPlanEditorFooter";
import { CompositionPlanEditorHeader } from "./CompositionPlanEditorHeader";
import { CompositionPlanGenerationHost } from "./CompositionPlanGenerationHost";
import { CompositionPlanRevisePanel } from "./CompositionPlanRevisePanel";

export interface CompositionPlanEditorProps {
  session: CompositionPlanEditorSession;
  unsupportedMessage?: string | null;
  project: Project;
  projectGeneration: number;
  audioTarget?: AudioGenerationTarget | null;
  toolDeps: ChatToolDeps;
  dispatch: (action: CompositionPlanEditorAction) => void;
  onClose?: () => void;
  canUseLatestChatDraft?: boolean;
  onUseLatestChatDraft?: () => void;
  onProviderSuggestionApplied?: (plan: CompositionPlan) => void;
  composerBusy?: boolean;
  previewActive?: boolean;
}

function buildSummary(
  session: CompositionPlanEditorSession,
  totalDurationMs: number,
  estimatedBars: number,
  project: Project,
): string {
  const sourceLabel =
    session.sourceKind === "clip-plan" ? "Clip plan · " : "Chat draft · ";
  return `${sourceLabel}${session.chunks.length} section${
    session.chunks.length === 1 ? "" : "s"
  } · ${(totalDurationMs / 1000).toFixed(1)}s total · ~${estimatedBars.toFixed(1)} bars estimated at ${
    project.tempo
  } BPM, ${timeSignatureLabel(project.timeSignature)}`;
}

export function CompositionPlanEditor({
  session,
  unsupportedMessage,
  project,
  projectGeneration,
  audioTarget,
  toolDeps,
  dispatch,
  onClose,
  canUseLatestChatDraft,
  onUseLatestChatDraft,
  onProviderSuggestionApplied,
  composerBusy = false,
  previewActive = false,
}: CompositionPlanEditorProps) {
  const [revisePrompt, setRevisePrompt] = useState("");
  const validation = useMemo(
    () => validateEditorPlan(session.chunks),
    [session.chunks],
  );
  const totalDurationMs = useMemo(
    () => getPlanTotalDurationMs(session.chunks),
    [session.chunks],
  );
  const estimatedBars = useMemo(
    () =>
      estimateBarsFromDurationMs(
        totalDurationMs,
        project.tempo,
        barBeats(project.timeSignature),
      ),
    [project.tempo, project.timeSignature, totalDurationMs],
  );

  const startBar =
    audioTarget?.barRange.startBar ??
    project.selection.barRange?.startBar ??
    0;
  const placementEndBar = audioTarget?.barRange.endBar;
  const exceedsPlacement = exceedsPlacementBars({
    startBar,
    estimatedBars,
    projectLengthBars: project.lengthBars,
    placementEndBar,
  });

  const sessionIdentity = useMemo(
    () => ({
      sourceKey: session.sourceKey,
      sourceKind: session.sourceKind,
      projectGeneration,
    }),
    [projectGeneration, session.sourceKey, session.sourceKind],
  );

  const operationContext = useMemo<CompositionPlanOperationContext>(
    () => sessionIdentity,
    [sessionIdentity],
  );

  const generationHostKey = `${sessionIdentity.sourceKey}:${sessionIdentity.sourceKind}:${sessionIdentity.projectGeneration}`;

  if (unsupportedMessage) {
    return (
      <section className="editor-plan-editor" aria-label="Composition plan editor">
        <p className="editor-plan-unsupported">{unsupportedMessage}</p>
      </section>
    );
  }

  const chunkValidationById = new Map(
    validation.chunkErrors.map((entry) => [entry.chunkId, entry]),
  );

  return (
    <CompositionPlanGenerationHost
      key={generationHostKey}
      sessionIdentity={sessionIdentity}
      toolDeps={toolDeps}
      audioTarget={audioTarget}
    >
      {(generation) => {
        const generationBlocked =
          composerBusy || previewActive || generation.busyOperation != null;
        const generationBlockedReason = composerBusy
          ? "Wait for the Composer assistant to finish before generating from this plan."
          : previewActive
            ? "Apply or reject the current preview before generating audio from this plan."
            : null;

        const handleGenerate = async () => {
          if (!validation.isValid || generationBlocked) return;
          generation.clearBlockedMessage();
          generation.clearStatusMessage();
          await generation.generate(toCompositionPlan(session.chunks), operationContext);
        };

        const handleRevise = async () => {
          const trimmed = revisePrompt.trim();
          if (!trimmed || !validation.isValid || generationBlocked) return;
          generation.clearBlockedMessage();
          generation.clearStatusMessage();
          const plan = toCompositionPlan(session.chunks);
          const revised = await generation.revise({
            prompt: trimmed,
            plan,
            context: operationContext,
          });
          if (
            revised &&
            validateGenerationOnlyPlan(revised) &&
            operationContext.sourceKey === session.sourceKey &&
            operationContext.sourceKind === session.sourceKind &&
            toolDeps.getProjectGeneration() === operationContext.projectGeneration
          ) {
            onProviderSuggestionApplied?.(revised);
            setRevisePrompt("");
          }
        };

        const handleApplyProviderSuggestion = () => {
          const suggestion = generation.providerFailure?.compositionPlanSuggestion;
          if (
            !suggestion ||
            generation.providerFailure?.compositionPlanSuggestionUnusable ||
            !validateGenerationOnlyPlan(suggestion)
          ) {
            return;
          }
          onProviderSuggestionApplied?.(suggestion);
          generation.clearProviderFailure();
        };

        return (
          <section className="editor-plan-editor" aria-label="Composition plan editor">
            <CompositionPlanEditorHeader
              session={session}
              summary={buildSummary(session, totalDurationMs, estimatedBars, project)}
              canUseLatestChatDraft={canUseLatestChatDraft}
              onUseLatestChatDraft={onUseLatestChatDraft}
              onClose={onClose}
              onAddChunk={() => dispatch({ type: "addChunk" })}
            />

            <CompositionPlanEditorAlerts
              exceedsPlacement={exceedsPlacement}
              placementEndBar={placementEndBar}
              startBar={startBar}
              generationBlockedReason={generationBlockedReason}
              blockedMessage={generation.blockedMessage}
              statusMessage={generation.statusMessage}
              planErrors={validation.planErrors}
              onDismissBlockedMessage={generation.clearBlockedMessage}
              onDismissStatusMessage={generation.clearStatusMessage}
            />

            <div className="editor-plan-chunks">
              {session.chunks.map((chunk, index) => (
                <CompositionPlanChunkEditor
                  key={chunk.id}
                  chunk={chunk}
                  index={index}
                  totalChunks={session.chunks.length}
                  validation={chunkValidationById.get(chunk.id)}
                  shouldFocus={session.focusChunkId === chunk.id}
                  onUpdate={(patch) =>
                    dispatch({ type: "updateChunk", chunkId: chunk.id, patch })
                  }
                  onMoveUp={() => dispatch({ type: "moveChunkUp", chunkId: chunk.id })}
                  onMoveDown={() =>
                    dispatch({ type: "moveChunkDown", chunkId: chunk.id })
                  }
                  onDuplicate={() =>
                    dispatch({ type: "duplicateChunk", chunkId: chunk.id })
                  }
                  onDelete={() => dispatch({ type: "deleteChunk", chunkId: chunk.id })}
                  onFocused={() => dispatch({ type: "clearFocus" })}
                />
              ))}
            </div>

            <CompositionPlanRevisePanel
              revisePrompt={revisePrompt}
              busyOperation={generation.busyOperation}
              generationBlocked={generationBlocked}
              validationValid={validation.isValid}
              reviseFailure={generation.reviseFailure}
              providerFailure={generation.providerFailure}
              onRevisePromptChange={setRevisePrompt}
              onRevise={() => void handleRevise()}
              onDismissReviseFailure={generation.clearReviseFailure}
              onApplyProviderSuggestion={handleApplyProviderSuggestion}
              onDismissProviderFailure={generation.clearProviderFailure}
            />

            <CompositionPlanEditorFooter
              busyOperation={generation.busyOperation}
              validationValid={validation.isValid}
              generationBlocked={generationBlocked}
              onCancel={generation.cancel}
              onGenerate={() => void handleGenerate()}
            />
          </section>
        );
      }}
    </CompositionPlanGenerationHost>
  );
}

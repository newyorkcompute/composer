"use client";

import { useCallback, useMemo, useState } from "react";
import { Plus, Square, Sparkles, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import {
  useCompositionPlanGeneration,
  type CompositionPlanOperationContext,
} from "@/hooks/useCompositionPlanGeneration";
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
        project.timeSignature.beatsPerBar,
      ),
    [project.tempo, project.timeSignature.beatsPerBar, totalDurationMs],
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

  const {
    busyOperation,
    blockedMessage,
    statusMessage,
    providerFailure,
    reviseFailure,
    generate,
    revise,
    cancel,
    clearProviderFailure,
    clearReviseFailure,
    clearBlockedMessage,
    clearStatusMessage,
  } = useCompositionPlanGeneration({
    deps: toolDeps,
    audioTarget,
    sessionIdentity,
  });

  const generationBlocked =
    composerBusy ||
    previewActive ||
    busyOperation != null;

  const generationBlockedReason = composerBusy
    ? "Wait for the Composer assistant to finish before generating from this plan."
    : previewActive
      ? "Apply or reject the current preview before generating a new plan preview."
      : null;

  const handleGenerate = useCallback(async () => {
    if (!validation.isValid || generationBlocked) return;
    clearBlockedMessage();
    clearStatusMessage();
    await generate(toCompositionPlan(session.chunks), operationContext);
  }, [
    clearBlockedMessage,
    clearStatusMessage,
    generate,
    generationBlocked,
    operationContext,
    session.chunks,
    validation.isValid,
  ]);

  const handleRevise = useCallback(async () => {
    const trimmed = revisePrompt.trim();
    if (!trimmed || !validation.isValid || generationBlocked) return;
    clearBlockedMessage();
    clearStatusMessage();
    const plan = toCompositionPlan(session.chunks);
    const revised = await revise({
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
  }, [
    clearBlockedMessage,
    clearStatusMessage,
    generationBlocked,
    onProviderSuggestionApplied,
    operationContext,
    revise,
    revisePrompt,
    session.chunks,
    session.sourceKey,
    session.sourceKind,
    toolDeps,
    validation.isValid,
  ]);

  const handleApplyProviderSuggestion = useCallback(() => {
    const suggestion = providerFailure?.compositionPlanSuggestion;
    if (
      !suggestion ||
      providerFailure?.compositionPlanSuggestionUnusable ||
      !validateGenerationOnlyPlan(suggestion)
    ) {
      return;
    }
    onProviderSuggestionApplied?.(suggestion);
    clearProviderFailure();
  }, [clearProviderFailure, onProviderSuggestionApplied, providerFailure]);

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

  const isBusy = busyOperation != null;

  return (
    <section className="editor-plan-editor" aria-label="Composition plan editor">
      <header className="editor-plan-editor-header">
        <div>
          <h3 className="editor-plan-editor-title">Composition plan</h3>
          <p className="editor-plan-editor-summary">
            {session.sourceKind === "clip-plan" ? "Clip plan · " : "Chat draft · "}
            {session.chunks.length} section{session.chunks.length === 1 ? "" : "s"} ·{" "}
            {(totalDurationMs / 1000).toFixed(1)}s total · ~
            {estimatedBars.toFixed(1)} bars estimated at {project.tempo} BPM,{" "}
            {project.timeSignature.beatsPerBar}/{project.timeSignature.beatUnit}
          </p>
        </div>
        <div className="editor-plan-editor-header-actions">
          {canUseLatestChatDraft && onUseLatestChatDraft && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onUseLatestChatDraft}
            >
              Use latest chat draft
            </Button>
          )}
          {onClose && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Close composition plan editor"
              onClick={onClose}
            >
              <X size={14} />
            </Button>
          )}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            aria-label="Add section"
            disabled={session.chunks.length >= 30}
            onClick={() => dispatch({ type: "addChunk" })}
          >
            <Plus size={14} aria-hidden />
            Add section
          </Button>
        </div>
      </header>

      {exceedsPlacement && (
        <p className="editor-plan-warning" role="status">
          Estimated length exceeds the project timeline
          {placementEndBar != null
            ? ` or selected placement (bars ${startBar + 1}–${placementEndBar})`
            : ""}
          .
        </p>
      )}

      {generationBlockedReason && (
        <p className="editor-plan-warning" role="status">
          {generationBlockedReason}
        </p>
      )}

      {blockedMessage && (
        <p className="editor-plan-field-error" role="alert">
          {blockedMessage}
          <Button type="button" variant="ghost" size="xs" onClick={clearBlockedMessage}>
            Dismiss
          </Button>
        </p>
      )}

      {statusMessage && (
        <p className="editor-plan-warning" role="status">
          {statusMessage}
          <Button type="button" variant="ghost" size="xs" onClick={clearStatusMessage}>
            Dismiss
          </Button>
        </p>
      )}

      {validation.planErrors.map((error) => (
        <p key={error} className="editor-plan-field-error" role="alert">
          {error}
        </p>
      ))}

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

      <div className="editor-plan-revise">
        <label className="editor-plan-field">
          <span>Revise with AI</span>
          <Textarea
            value={revisePrompt}
            rows={2}
            placeholder="Describe how to adjust the plan…"
            aria-label="AI revision prompt"
            disabled={isBusy || generationBlocked}
            onChange={(event) => setRevisePrompt(event.target.value)}
          />
        </label>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={
            !revisePrompt.trim() ||
            !validation.isValid ||
            isBusy ||
            generationBlocked
          }
          onClick={() => void handleRevise()}
        >
          <Sparkles size={14} aria-hidden />
          {busyOperation === "revise" ? "Revising…" : "Revise with AI"}
        </Button>
        {reviseFailure && (
          <p className="editor-plan-field-error" role="alert">
            {reviseFailure}
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={clearReviseFailure}
            >
              Dismiss
            </Button>
          </p>
        )}
      </div>

      {providerFailure && (
        <div className="editor-plan-provider-failure" role="alert">
          <p>{providerFailure.message}</p>
          {providerFailure.compositionPlanSuggestion &&
            !providerFailure.compositionPlanSuggestionUnusable && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleApplyProviderSuggestion}
              >
                Use provider suggestion
              </Button>
            )}
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={clearProviderFailure}
          >
            Dismiss
          </Button>
        </div>
      )}

      <footer className="editor-plan-editor-footer">
        {isBusy ? (
          <Button
            type="button"
            variant="destructive"
            size="sm"
            aria-label={
              busyOperation === "revise" ? "Stop plan revision" : "Stop generation"
            }
            onClick={cancel}
          >
            <Square size={14} aria-hidden />
            Stop
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            disabled={!validation.isValid || generationBlocked}
            onClick={() => void handleGenerate()}
          >
            Generate preview
          </Button>
        )}
      </footer>
    </section>
  );
}

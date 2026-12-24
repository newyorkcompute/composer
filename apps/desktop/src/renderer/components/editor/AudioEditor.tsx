"use client";

import { barBeats } from "@composer/desktop/shared/time-signature";
import { useCallback, useMemo, type ReactNode } from "react";
import { setActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import type { AudioClipEdits } from "@/hooks/useAudioClipEdits";
import { waveformCache } from "@/lib/audio/waveform-cache";
import type { AudioClip } from "@/lib/project";
import { cn } from "@/lib/utils";
import { AudioEditorClipContent } from "./AudioEditorClipContent";
import { AudioEditorHeader } from "./AudioEditorHeader";
import { PanelResizeSeparator } from "./PanelResizeSeparator";
import { useAudioEditorSelection } from "./useAudioEditorSelection";
import { useTempoMatchToggle } from "./useTempoMatchToggle";
import type { AudioInpaintTarget } from "@/lib/music/audio-inpaint-preview";
import type { AudioReferenceConditioningTarget } from "@/lib/music/audio-reference-conditioning-preview";
import type { AudioStemSeparationTarget } from "@/lib/music/audio-stem-separation-preview";
import { findTrackHeaderAccentColor } from "@/lib/editor/track-accent-color";
import type { CompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import {
  isGeneratedInpaintEligibleClip,
  resolveInpaintTargetForClip,
} from "@/lib/music/inpaint-selection";
import {
  isReferenceConditioningEligibleClip,
  resolveReferenceConditioningTargetForClip,
} from "@/lib/music/reference-conditioning-selection";

interface AudioEditorProps {
  /** Switches the bottom panel to the track's devices and back. */
  viewTabs: ReactNode;
  clipEdits: AudioClipEdits;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  panelHeight: number;
  onPanelHeightPreview: (height: number) => void;
  onPanelHeightChange: (height: number) => void;
  panelHeightBounds: {
    min: number;
    max: number;
    default: number;
  };
  onTryAgain?: () => void;
  onOpenInpaintSelection?: (target: AudioInpaintTarget) => void;
  onOpenReferenceConditioning?: (target: AudioReferenceConditioningTarget) => void;
  onOpenStemSeparation?: (target: AudioStemSeparationTarget) => void;
  onOpenCompositionPlan?: (clipId: string, plan: CompositionPlan) => void;
}

function submittedCompositionPlan(clip: AudioClip | null): CompositionPlan | null {
  const metadata = clip?.generationMetadata;
  return metadata && "submittedCompositionPlan" in metadata
    ? (metadata.submittedCompositionPlan ?? null)
    : null;
}

export function AudioEditor({
  viewTabs,
  clipEdits,
  collapsed,
  onCollapsedChange,
  panelHeight,
  onPanelHeightPreview,
  onPanelHeightChange,
  panelHeightBounds,
  onTryAgain,
  onOpenInpaintSelection,
  onOpenReferenceConditioning,
  onOpenStemSeparation,
  onOpenCompositionPlan,
}: AudioEditorProps) {
  const {
    project,
    selectedClipContext,
    selectedClip,
    isPreviewClip,
    isLocked,
    isDisabled,
  } = useAudioEditorSelection();

  const inpaintTarget = useMemo(() => {
    if (
      !selectedClip ||
      isPreviewClip ||
      isLocked ||
      !isGeneratedInpaintEligibleClip(selectedClip)
    ) {
      return null;
    }
    return resolveInpaintTargetForClip({
      clip: selectedClip,
      tempoBpm: project.tempo,
      beatsPerBar: barBeats(project.timeSignature),
      selectionBarRange: project.selection.barRange,
    });
  }, [
    isLocked,
    isPreviewClip,
    project.selection.barRange,
    project.tempo,
    project.timeSignature,
    selectedClip,
  ]);

  const referenceTarget = useMemo(() => {
    if (
      !selectedClip ||
      !isReferenceConditioningEligibleClip(selectedClip, isPreviewClip) ||
      isLocked
    ) {
      return null;
    }
    return resolveReferenceConditioningTargetForClip({
      clip: selectedClip,
      tempoBpm: project.tempo,
      beatsPerBar: barBeats(project.timeSignature),
      selectionBarRange: project.selection.barRange,
    });
  }, [
    isLocked,
    isPreviewClip,
    project.selection.barRange,
    project.tempo,
    project.timeSignature,
    selectedClip,
  ]);

  const canRegenerateSelection =
    inpaintTarget != null && onOpenInpaintSelection != null;

  const handleRegenerateSelection = useCallback(() => {
    if (
      !selectedClip ||
      !selectedClipContext ||
      !onOpenInpaintSelection ||
      !inpaintTarget
    ) {
      return;
    }
    onOpenInpaintSelection({
      clipId: selectedClip.id,
      trackId: selectedClipContext.trackId,
      barRange: inpaintTarget.barRange,
    });
  }, [
    inpaintTarget,
    onOpenInpaintSelection,
    selectedClip,
    selectedClipContext,
  ]);

  const canUseAsReference =
    referenceTarget != null && onOpenReferenceConditioning != null;

  const handleUseAsReference = useCallback(() => {
    if (
      !selectedClip ||
      !selectedClipContext ||
      !onOpenReferenceConditioning ||
      !referenceTarget
    ) {
      return;
    }
    onOpenReferenceConditioning({
      clipId: selectedClip.id,
      trackId: selectedClipContext.trackId,
      barRange: referenceTarget.barRange,
    });
  }, [
    onOpenReferenceConditioning,
    referenceTarget,
    selectedClip,
    selectedClipContext,
  ]);

  const canSeparateStems =
    selectedClip != null &&
    !isPreviewClip &&
    !isLocked &&
    onOpenStemSeparation != null;

  const handleSeparateStems = useCallback(() => {
    if (!selectedClip || !selectedClipContext || !onOpenStemSeparation) {
      return;
    }
    onOpenStemSeparation({
      clipId: selectedClip.id,
      trackId: selectedClipContext.trackId,
    });
  }, [onOpenStemSeparation, selectedClip, selectedClipContext]);

  const submittedPlan = submittedCompositionPlan(selectedClip);
  const canEditPlan =
    submittedPlan != null && onOpenCompositionPlan != null && !isPreviewClip;

  const handleEditPlan = useCallback(() => {
    if (!selectedClip || !submittedPlan || !onOpenCompositionPlan) {
      return;
    }
    onOpenCompositionPlan(selectedClip.id, submittedPlan);
  }, [onOpenCompositionPlan, selectedClip, submittedPlan]);

  const { tempoToggle, onToggleTempoMatch } = useTempoMatchToggle(
    selectedClipContext,
    !isPreviewClip && !isLocked,
  );

  return (
    <div
      className={cn(
        "editor-piano-roll editor-audio-editor",
        isDisabled && "is-disabled",
        collapsed && "is-collapsed",
      )}
      role="region"
      aria-label="Audio editor"
      onPointerDownCapture={() => {
        setActiveEditingSurface("arrangement");
      }}
    >
      {!collapsed && (
        <PanelResizeSeparator
          orientation="horizontal"
          value={panelHeight}
          min={panelHeightBounds.min}
          max={panelHeightBounds.max}
          defaultValue={panelHeightBounds.default}
          onChange={onPanelHeightPreview}
          onCommit={onPanelHeightChange}
          className="editor-resize-handle-piano"
          label="Resize audio editor. Drag up to expand, down to shrink. Double-click to reset."
        />
      )}

      <AudioEditorHeader
        viewTabs={viewTabs}
        collapsed={collapsed}
        onCollapsedChange={onCollapsedChange}
        selectedClip={selectedClip}
        trackName={selectedClipContext?.trackName}
        isPreviewClip={isPreviewClip}
        isLocked={isLocked}
      />

      <div
        className="editor-piano-roll-body editor-audio-editor-body"
        hidden={collapsed}
        inert={collapsed}
      >
        {selectedClip ? (
          <AudioEditorClipContent
            clip={selectedClip}
            tempoBpm={project.tempo}
            beatsPerBar={barBeats(project.timeSignature)}
            barRange={project.selection.barRange}
            accentColor={findTrackHeaderAccentColor(
              selectedClipContext?.trackId,
              project.tracks,
            )}
            cacheNamespace={waveformCache.getNamespace()}
            tempoToggle={tempoToggle}
            onToggleTempoMatch={onToggleTempoMatch}
            clipEdits={!isPreviewClip && !isLocked ? clipEdits : null}
            onTryAgain={onTryAgain}
            canRegenerateSelection={canRegenerateSelection}
            onRegenerateSelection={handleRegenerateSelection}
            canUseAsReference={canUseAsReference}
            onUseAsReference={handleUseAsReference}
            canSeparateStems={canSeparateStems}
            onSeparateStems={handleSeparateStems}
            canEditPlan={canEditPlan}
            onEditPlan={handleEditPlan}
          />
        ) : (
          <div className="editor-audio-editor-empty">
            <strong>Audio inspector</strong>
            <span>Select an audio clip in the arrangement to inspect its waveform and envelope.</span>
          </div>
        )}
      </div>
    </div>
  );
}

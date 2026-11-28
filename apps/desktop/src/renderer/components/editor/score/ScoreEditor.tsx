"use client";

import { useCallback, useMemo } from "react";
import { PanelResizeSeparator } from "../PanelResizeSeparator";
import { ScoreHeader } from "./ScoreHeader";
import { ScoreStaff } from "./ScoreStaff";
import { useProjectStoreWithSelection } from "@/hooks/useProjectStore";
import { setActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import {
  findSelectedMidiClip,
  isPreviewOnlyClip,
  sourceDurationForMidiClip,
} from "@/lib/project";
import {
  SCORE_MAX_MEASURES,
  clipNotesToScoreModel,
  projectHasExportableMusicXml,
} from "@/lib/score";
import { cn } from "@/lib/utils";
import type { MidiDetailView } from "../midi-detail-view";

export type ScoreEditorProps = {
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
  detailView: MidiDetailView;
  onDetailViewChange: (view: MidiDetailView) => void;
  onExportMusicXml: () => void;
  onImportMusicXml: () => void;
};

export function ScoreEditor({
  collapsed,
  onCollapsedChange,
  panelHeight,
  onPanelHeightPreview,
  onPanelHeightChange,
  panelHeightBounds,
  detailView,
  onDetailViewChange,
  onExportMusicXml,
  onImportMusicXml,
}: ScoreEditorProps) {
  const { project, store, dispatch } = useProjectStoreWithSelection();
  const selected = useMemo(() => findSelectedMidiClip(project), [project]);
  const selectedClip = selected?.clip ?? null;
  const isPreviewClip = selected
    ? isPreviewOnlyClip(store, selected.trackId, selected.clip.id)
    : false;
  const isLockedClip = Boolean(selectedClip?.locked);
  const isDisabled = !selectedClip;

  const scoreModel = useMemo(() => {
    if (!selectedClip) return null;
    const durationBeats = sourceDurationForMidiClip(selectedClip);
    return clipNotesToScoreModel(selectedClip.notes, {
      clipStartBeat: selectedClip.startBeat,
      clipDurationBeats: durationBeats,
      key: project.key,
      scale: project.scale,
      beatsPerBar: project.timeSignature.beatsPerBar,
      beatUnit: project.timeSignature.beatUnit,
    });
  }, [project.key, project.scale, project.timeSignature, selectedClip]);

  const selectedNoteIds = useMemo(() => {
    if (!selectedClip) return [] as string[];
    const clipNoteIds = new Set(selectedClip.notes.map((note) => note.id));
    return project.selection.noteIds.filter((id) => clipNoteIds.has(id));
  }, [project.selection.noteIds, selectedClip]);

  const canExportMusicXml = projectHasExportableMusicXml(project);

  const handleNoteIdsSelect = useCallback(
    (noteIds: readonly string[], additive: boolean) => {
      if (!selectedClip) return;
      const nextIds = additive
        ? Array.from(new Set([...project.selection.noteIds, ...noteIds]))
        : [...noteIds];
      dispatch({
        type: "SET_SELECTION",
        selection: { ...project.selection, noteIds: nextIds },
      });
    },
    [dispatch, project.selection, selectedClip],
  );

  return (
    <div
      className={cn(
        "editor-piano-roll editor-score-editor",
        isDisabled && "is-disabled",
        collapsed && "is-collapsed",
      )}
      role="region"
      aria-label="Score"
      onPointerDownCapture={() => {
        setActiveEditingSurface("piano-roll");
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
          label="Resize score. Drag up to expand, down to shrink. Double-click to reset."
        />
      )}

      <ScoreHeader
        collapsed={collapsed}
        onCollapsedChange={onCollapsedChange}
        detailView={detailView}
        onDetailViewChange={onDetailViewChange}
        selectedClip={selectedClip}
        isPreviewClip={isPreviewClip}
        isLockedClip={isLockedClip}
        canExportMusicXml={canExportMusicXml}
        onExportMusicXml={onExportMusicXml}
        onImportMusicXml={onImportMusicXml}
      />

      {!collapsed && isPreviewClip && (
        <p className="editor-detail-notice is-warning">
          Apply or reject the preview to edit notes in this clip.
        </p>
      )}

      {!collapsed && !isPreviewClip && isLockedClip && (
        <p className="editor-detail-notice">
          This clip is locked. Notes are read-only, but you can still view and
          select them.
        </p>
      )}

      {!collapsed && scoreModel?.truncated && (
        <p className="editor-detail-notice">
          Showing the first {SCORE_MAX_MEASURES} measures of this clip.
        </p>
      )}

      <div
        className="editor-piano-roll-body editor-score-editor-body"
        hidden={collapsed}
        inert={collapsed}
      >
        {isDisabled ? (
          <div className="editor-score-empty" role="status">
            <strong>Select a MIDI clip</strong>
            <span>Staff notation appears for the selected clip.</span>
          </div>
        ) : (
          <ScoreStaff
            model={scoreModel}
            selectedNoteIds={selectedNoteIds}
            onNoteIdsSelect={handleNoteIdsSelect}
          />
        )}
      </div>
    </div>
  );
}

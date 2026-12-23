"use client";

import { useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { useArrangementScrollViewport } from "@/hooks/useArrangementScrollViewport";
import { useArrangementZoom } from "@/hooks/useArrangementZoom";
import { useProjectStoreWithSelection } from "@/hooks/useProjectStore";
import { useTrackReorder } from "@/hooks/useTrackReorder";
import { useTrackReorderPreview } from "@/hooks/useTrackReorderPreview";
import { isTrackAudible } from "@/lib/audio/track-audible";
import { playbackEngine } from "@/lib/audio/playback-engine";
import {
  createOpenTrackSelection,
  createSelectTrackSelection,
} from "@/lib/editor/track-list";
import { resolveTrackHeaderAccentColor } from "@/lib/editor/track-accent-color";
import { projectWithTrackReorderPreview } from "@/lib/editor/track-reorder";
import { bindTrackReorderOverlay } from "@/lib/editor/track-reorder-overlay";
import {
  createEmptyAudioTrack,
  createEmptyMidiTrack,
  duplicateTrack,
  nextNumberedTrackName,
  unusedTrackIds,
  type TrackId,
} from "@/lib/project";
import { useAutomationLaneUi } from "@/hooks/useAutomationLaneUi";
import { resetAutomationLaneUiForProject } from "@/lib/editor/automation-lane-ui-store";
import { TrackRow } from "./track-list/TrackRow";

export function TrackList({
  onOpenTrack,
  onOpenDevices,
}: {
  onOpenTrack?: () => void;
  onOpenDevices?: () => void;
} = {}) {
  const { project, dispatch } = useProjectStoreWithSelection();
  const { trackRowHeight } = useArrangementZoom();
  const listRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const selectionBarRangeRef = useRef(project.selection.barRange);
  useLayoutEffect(() => {
    selectionBarRangeRef.current = project.selection.barRange;
  });
  const tracksRef = useRef(project.tracks);
  useLayoutEffect(() => {
    tracksRef.current = project.tracks;
  });
  const automationUi = useAutomationLaneUi();
  useLayoutEffect(() => {
    resetAutomationLaneUiForProject(
      project.id,
      project.tracks.map((track) => track.id),
    );
  }, [project.id, project.tracks]);
  const selectedTrackIdSet = new Set(project.selection.trackIds);
  const reorderPreview = useTrackReorderPreview();
  const displayProject = useMemo(
    () =>
      projectWithTrackReorderPreview(
        project,
        reorderPreview?.trackId ?? null,
        reorderPreview?.toIndex ?? null,
      ),
    [project, reorderPreview],
  );
  const tracks = displayProject.tracks;
  const projectTrackIds = useMemo(
    () => project.tracks.map((track) => track.id),
    [project.tracks],
  );
  const resolveAccentColor = useCallback(
    (trackId: TrackId) => {
      const track = tracksRef.current.find((candidate) => candidate.id === trackId);
      if (!track) return "var(--gray-500)";
      return resolveTrackHeaderAccentColor(track, projectTrackIds);
    },
    [projectTrackIds],
  );
  const { beginTrackDrag } = useTrackReorder({
    project,
    dispatch,
    trackRowHeight,
    listRef,
    resolveAccentColor,
  });
  useLayoutEffect(() => {
    bindTrackReorderOverlay(overlayRef.current);
    return () => bindTrackReorderOverlay(null);
  }, []);
  const onSelectTrack = useCallback(
    (trackId: TrackId) => {
      dispatch({
        type: "SET_SELECTION",
        selection: createSelectTrackSelection(trackId, selectionBarRangeRef.current),
      });
    },
    [dispatch],
  );
  const handleOpenTrack = useCallback(
    (trackId: TrackId) => {
      const track = tracksRef.current.find((candidate) => candidate.id === trackId);
      if (!track) return;
      dispatch({
        type: "SET_SELECTION",
        selection: createOpenTrackSelection(
          track,
          selectionBarRangeRef.current,
          playbackEngine.getCurrentBeat(),
        ),
      });
      onOpenTrack?.();
    },
    [dispatch, onOpenTrack],
  );
  const handleOpenDevices = useCallback(
    (trackId: TrackId) => {
      onSelectTrack(trackId);
      onOpenDevices?.();
    },
    [onOpenDevices, onSelectTrack],
  );
  const selectCreatedTrack = useCallback(
    (trackId: TrackId) => {
      dispatch({
        type: "SET_SELECTION",
        selection: createSelectTrackSelection(trackId, selectionBarRangeRef.current),
      });
    },
    [dispatch],
  );
  const handleCreateTrack = useCallback(
    (afterTrackId: TrackId, kind: "midi" | "audio") => {
      const tracks = tracksRef.current;
      const name = nextNumberedTrackName(tracks, kind);
      if (kind === "midi") {
        const track = createEmptyMidiTrack(name);
        dispatch({ type: "ADD_MIDI_TRACK", track, afterTrackId });
        selectCreatedTrack(track.id);
        return;
      }
      const track = createEmptyAudioTrack(name);
      dispatch({ type: "ADD_AUDIO_TRACK", track, afterTrackId });
      selectCreatedTrack(track.id);
    },
    [dispatch, selectCreatedTrack],
  );
  const handleDuplicateTrack = useCallback(
    (trackId: TrackId, includeContent: boolean) => {
      const source = tracksRef.current.find((candidate) => candidate.id === trackId);
      if (!source) return;
      const track = duplicateTrack(source, { includeContent });
      if (track.kind === "midi") {
        dispatch({ type: "ADD_MIDI_TRACK", track, afterTrackId: source.id });
      } else {
        dispatch({ type: "ADD_AUDIO_TRACK", track, afterTrackId: source.id });
      }
      selectCreatedTrack(track.id);
    },
    [dispatch, selectCreatedTrack],
  );
  const handleDeleteUnusedTracks = useCallback(() => {
    const trackIds = unusedTrackIds(tracksRef.current);
    if (trackIds.length === 0) return;
    dispatch({ type: "REMOVE_TRACKS", trackIds });
  }, [dispatch]);
  const unusedTrackCount = project.tracks.filter((track) => track.clips.length === 0).length;
  const viewport = useArrangementScrollViewport(listRef, ".editor-track-scroll", {
    trackRowHeight,
    pixelsPerBeat: 1,
    trackCount: tracks.length,
    includeHorizontal: false,
  });

  return (
    // react-doctor-disable-next-line react-doctor/prefer-tag-over-role -- CSS grid track list cannot use table layout
    <div ref={listRef} className="editor-track-list" role="table" aria-label="Tracks">
      {viewport.topSpacerHeight > 0 && (
        <div
          className="editor-virtual-spacer"
          style={{ "--spacer-height": `${viewport.topSpacerHeight}px` }}
          data-track-spacer="top"
          data-track-index={Math.max(0, viewport.trackIndexRange.startIndex - 1)}
          aria-hidden
        />
      )}
      {tracks
        .slice(viewport.trackIndexRange.startIndex, viewport.trackIndexRange.endIndex)
        .map((track, sliceIndex) => {
          const index = viewport.trackIndexRange.startIndex + sliceIndex;
          const isDragging = reorderPreview?.trackId === track.id;
          return (
            <TrackRow
              key={track.id}
              track={track}
              index={index}
              isSelected={selectedTrackIdSet.has(track.id)}
              isDragging={isDragging}
              isAudible={isTrackAudible(track, tracks)}
              accentColor={resolveTrackHeaderAccentColor(track, projectTrackIds)}
              trackRowHeight={trackRowHeight}
              dispatch={dispatch}
              onSelectTrack={onSelectTrack}
              onOpenTrack={handleOpenTrack}
              onOpenDevices={handleOpenDevices}
              onBeginTrackDrag={beginTrackDrag}
              onCreateTrack={handleCreateTrack}
              onDuplicateTrack={handleDuplicateTrack}
              onDeleteUnusedTracks={handleDeleteUnusedTracks}
              unusedTrackCount={unusedTrackCount}
              automationUi={automationUi}
              project={project}
            />
          );
        })}
      {viewport.bottomSpacerHeight > 0 && (
        <div
          className="editor-virtual-spacer"
          style={{ "--spacer-height": `${viewport.bottomSpacerHeight}px` }}
          data-track-spacer="bottom"
          data-track-index={viewport.trackIndexRange.endIndex}
          aria-hidden
        />
      )}
      {typeof document !== "undefined" &&
        createPortal(
          <div
            ref={overlayRef}
            className="editor-track-reorder-overlay"
            hidden
            aria-hidden
          >
            <div
              className="editor-track-type-tile"
              data-reorder-overlay-accent
              aria-hidden
            />
            <span
              className="editor-track-reorder-overlay-label"
              data-reorder-overlay-label
            />
          </div>,
          document.body,
        )}
    </div>
  );
}

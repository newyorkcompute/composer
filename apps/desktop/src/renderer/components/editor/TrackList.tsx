"use client";

import { useCallback, useRef, useLayoutEffect } from "react";
import { useArrangementScrollViewport } from "@/hooks/useArrangementScrollViewport";
import { useArrangementZoom } from "@/hooks/useArrangementZoom";
import { useProjectStoreWithSelection } from "@/hooks/useProjectStore";
import { isTrackAudible } from "@/lib/audio/track-audible";
import { playbackEngine } from "@/lib/audio/playback-engine";
import {
  createOpenTrackSelection,
  createSelectTrackSelection,
} from "@/lib/editor/track-list";
import type { TrackId } from "@/lib/project";
import { useAutomationLaneUi } from "@/hooks/useAutomationLaneUi";
import { resetAutomationLaneUiForProject } from "@/lib/editor/automation-lane-ui-store";
import { TrackRow } from "./track-list/TrackRow";

export function TrackList({
  onOpenTrack,
}: {
  onOpenTrack?: () => void;
} = {}) {
  const { project, dispatch } = useProjectStoreWithSelection();
  const { trackRowHeight } = useArrangementZoom();
  const listRef = useRef<HTMLDivElement>(null);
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
  const tracks = project.tracks;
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
          className="editor-track-spacer"
          style={{ height: viewport.topSpacerHeight }}
          data-track-spacer="top"
          data-track-index={Math.max(0, viewport.trackIndexRange.startIndex - 1)}
          aria-hidden
        />
      )}
      {tracks
        .slice(viewport.trackIndexRange.startIndex, viewport.trackIndexRange.endIndex)
        .map((track, sliceIndex) => {
          const index = viewport.trackIndexRange.startIndex + sliceIndex;
          return (
            <TrackRow
              key={track.id}
              track={track}
              index={index}
              isSelected={selectedTrackIdSet.has(track.id)}
              isAudible={isTrackAudible(track, tracks)}
              trackRowHeight={trackRowHeight}
              dispatch={dispatch}
              onSelectTrack={onSelectTrack}
              onOpenTrack={handleOpenTrack}
              automationUi={automationUi}
              project={project}
            />
          );
        })}
      {viewport.bottomSpacerHeight > 0 && (
        <div
          className="editor-track-spacer"
          style={{ height: viewport.bottomSpacerHeight }}
          data-track-spacer="bottom"
          data-track-index={viewport.trackIndexRange.endIndex}
          aria-hidden
        />
      )}
    </div>
  );
}

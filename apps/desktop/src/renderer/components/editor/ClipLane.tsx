"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useArrangementScrollViewport } from "@/hooks/useArrangementScrollViewport";
import { useClipDrag } from "@/hooks/useClipDrag";
import { useClipMarqueeSelection } from "@/hooks/useClipMarqueeSelection";
import { useArrangementSession, useSetSelectionBarRange } from "@/hooks/useArrangementSession";
import { useArrangementZoom } from "@/hooks/useArrangementZoom";
import { useProjectStore } from "@/hooks/useProjectStore";
import {
  projectEndBeat,
  snapBeatForMode,
  snapBeatsForMode,
  type ClipGroupItem,
} from "@/lib/editor/clip-edit";
import type { ArrangementClipCommands } from "@/hooks/useArrangementClipCommands";
import {
  applyAudioClipControlKeyboard,
  parseAudioClipControlKeyboard,
  type AudioClipControlKind,
  type AudioClipTrimOptions,
} from "@/lib/editor/audio-clip-control-keyboard";
import {
  audioSourceDurationBeats,
} from "@/lib/editor/audio-clip-edit";
import { isTrackAudible } from "@/lib/audio/track-audible";
import { waveformCache } from "@/lib/audio/waveform-cache";
import {
  focusClipById,
  setActiveEditingSurface,
} from "@/lib/editor/active-editing-surface";
import {
  barToPx,
  barGridBackground,
  HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR,
  pointerXToContentPx,
  pxToBeat,
} from "@/lib/editor/zoom";
import { isPreviewOnlyClip } from "@/lib/project";
import type {
  AudioClip,
  BarRange,
  ClipId,
  MidiClip,
  Track,
  TrackId,
} from "@/lib/project";
import { filterClipsInViewport } from "@/lib/editor/viewport-window";
import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import {
  applyClipClickSelection,
  buildClipGroupItems,
  isAudioClipControlKind,
  isClipDragMode,
  resolveClipFromElement,
  selectionForClipIds,
} from "@/lib/editor/clip-lane-selection";
import { AudioGenerationDraftRange } from "./AudioGenerationDraftRange";
import { ClipBlock } from "./ClipBlock";
import {
  ClipLaneContextMenu,
  type LaneContextMenuState,
} from "./ClipLaneContextMenu";
import { ClipLanePlayhead } from "./ClipLanePlayhead";

export function ClipLane({
  commands,
  onClipOpen,
  onGenerateAudioHere,
  audioGenerationDraft,
  onAudioGenerationDraftRangeChange,
}: {
  commands: ArrangementClipCommands;
  onClipOpen?: () => void;
  onGenerateAudioHere?: (target: AudioGenerationTarget) => void;
  audioGenerationDraft?: AudioGenerationTarget | null;
  onAudioGenerationDraftRangeChange?: (barRange: BarRange) => void;
}) {
  const { project, store, dispatch } = useProjectStore();
  const { snapMode } = useArrangementSession();
  const setSelectionBarRange = useSetSelectionBarRange();
  const { pixelsPerBeat, trackRowHeight } = useArrangementZoom();
  const { beatsPerBar } = project.timeSignature;
  const totalWidth = barToPx(project.lengthBars, beatsPerBar, pixelsPerBeat);
  const gridBackground = barGridBackground(beatsPerBar, pixelsPerBeat);

  const clipAreaRef = useRef<HTMLDivElement>(null);
  const clipDragRef = useRef<unknown | null>(null);
  const suppressLaneClickRef = useRef(false);
  const projectRef = useRef(project);
  const storeRef = useRef(store);
  const dispatchRef = useRef(dispatch);
  const pixelsPerBeatRef = useRef(pixelsPerBeat);
  const trackRowHeightRef = useRef(trackRowHeight);
  const snapModeRef = useRef(snapMode);

  projectRef.current = project;
  storeRef.current = store;
  dispatchRef.current = dispatch;
  pixelsPerBeatRef.current = pixelsPerBeat;
  trackRowHeightRef.current = trackRowHeight;
  snapModeRef.current = snapMode;

  const [laneMenu, setLaneMenu] = useState<LaneContextMenuState | null>(null);

  const clipGroupItems = useMemo(
    () => buildClipGroupItems(project.tracks),
    [project.tracks],
  );

  useEffect(() => {
    if (!laneMenu) return;
    const close = () => setLaneMenu(null);
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", close);
    };
  }, [laneMenu]);

  const suppressLaneClickAfterDraftDrag = useCallback(() => {
    suppressLaneClickRef.current = true;
    window.setTimeout(() => {
      suppressLaneClickRef.current = false;
    }, 0);
  }, []);

  const selectedClipIds = project.selection.clipIds;

  const viewport = useArrangementScrollViewport(clipAreaRef, ".editor-clip-scroll-wrap", {
    trackRowHeight,
    pixelsPerBeat,
    trackCount: project.tracks.length,
    maxBeat: projectEndBeat(project.lengthBars, beatsPerBar),
  });

  const getMovableSelectedItems = useCallback(
    (selectedIds: readonly ClipId[]): ClipGroupItem[] => {
      const selected = new Set(selectedIds);
      return clipGroupItems.filter(
        (item) =>
          selected.has(item.clip.id) &&
          !item.clip.locked &&
          !isPreviewOnlyClip(storeRef.current, item.trackId, item.clip.id),
      );
    },
    [clipGroupItems],
  );

  const resolveMoveItems = useCallback(
    (trackId: TrackId, clipId: ClipId, selectedIds: readonly ClipId[]): ClipGroupItem[] => {
      const isSelected = selectedIds.includes(clipId);
      if (isSelected) {
        const movable = getMovableSelectedItems(selectedIds);
        if (movable.some((item) => item.clip.id === clipId)) return movable;
      }

      const item = clipGroupItems.find(
        (candidate) => candidate.trackId === trackId && candidate.clip.id === clipId,
      );
      if (!item || item.clip.locked || isPreviewOnlyClip(storeRef.current, trackId, clipId)) {
        return [];
      }
      return [item];
    },
    [clipGroupItems, getMovableSelectedItems],
  );

  const setClipSelection = useCallback(
    (clipId: ClipId, trackId: TrackId, additive: boolean) => {
      const currentProject = projectRef.current;
      setActiveEditingSurface("arrangement");
      dispatchRef.current({
        type: "SET_SELECTION",
        selection: applyClipClickSelection(
          clipId,
          trackId,
          currentProject.tracks,
          currentProject.selection,
          additive,
        ),
      });
      focusClipById(clipAreaRef.current, clipId);
    },
    [],
  );

  const setClipIdsSelection = useCallback((clipIds: readonly ClipId[]) => {
    const currentProject = projectRef.current;
    setActiveEditingSurface("arrangement");
    dispatchRef.current({
      type: "SET_SELECTION",
      selection: {
        ...currentProject.selection,
        ...selectionForClipIds(currentProject.tracks, clipIds),
      },
    });
    const primaryClipId = clipIds[clipIds.length - 1];
    if (primaryClipId) {
      focusClipById(clipAreaRef.current, primaryClipId);
    }
  }, []);

  const handleLaneClick = useCallback(
    (beat: number, trackId: TrackId) => {
      const bar = Math.floor(beat / beatsPerBar);
      setActiveEditingSurface("arrangement");
      setSelectionBarRange(
        { startBar: bar, endBar: bar + 4 },
        {
          trackIds: [trackId],
          clipIds: [],
          noteIds: [],
        },
      );
    },
    [beatsPerBar, setSelectionBarRange],
  );

  const {
    marqueeDragRef,
    marqueeRect,
    marqueePreviewClipIds,
    handleRowPointerDown,
    handleSpacerPointerDown,
    resolveTrackIndexFromClientY,
  } = useClipMarqueeSelection({
    clipAreaRef,
    clipDragRef,
    suppressLaneClickRef,
    clipGroupItems,
    projectRef,
    storeRef,
    pixelsPerBeatRef,
    trackRowHeightRef,
    setClipIdsSelection,
    handleLaneClick,
  });

  const { movePreviewByClipId, beginClipDrag, bindClipElement } = useClipDrag({
    clipDragRef,
    marqueeDragRef,
    suppressLaneClickRef,
    projectRef,
    dispatchRef,
    pixelsPerBeatRef,
    snapModeRef,
    beatsPerBar,
    resolveMoveItems,
    setClipSelection,
    setClipIdsSelection,
  });

  const displaySelectedClipIds = marqueePreviewClipIds ?? selectedClipIds;
  const selectedClipIdSet = useMemo(
    () => new Set(displaySelectedClipIds),
    [displaySelectedClipIds],
  );

  const alwaysKeepClipIds = useMemo(() => {
    const ids = new Set<string>(displaySelectedClipIds);
    if (movePreviewByClipId) {
      for (const id of movePreviewByClipId.keys()) {
        ids.add(id);
      }
    }
    const active = document.activeElement;
    if (active && clipAreaRef.current?.contains(active)) {
      const clipElement = active.closest("[data-clip-id]") as HTMLElement | null;
      const focusedClipId = clipElement?.dataset.clipId;
      if (focusedClipId) ids.add(focusedClipId);
    }
    return ids;
  }, [displaySelectedClipIds, movePreviewByClipId, viewport.beatRange, viewport.trackIndexRange]);

  const selectTrackOnly = useCallback((trackId: TrackId) => {
    const currentProject = projectRef.current;
    setActiveEditingSurface("arrangement");
    dispatchRef.current({
      type: "SET_SELECTION",
      selection: {
        ...currentProject.selection,
        trackIds: [trackId],
        clipIds: [],
        noteIds: [],
      },
    });
  }, []);

  const selectAllClipsOnTrack = useCallback((trackId: TrackId) => {
    const currentProject = projectRef.current;
    const track = currentProject.tracks.find((candidate) => candidate.id === trackId);
    if (!track) return;

    setActiveEditingSurface("arrangement");
    dispatchRef.current({
      type: "SET_SELECTION",
      selection: {
        ...currentProject.selection,
        trackIds: [trackId],
        clipIds: track.clips.map((clip) => clip.id),
        noteIds: [],
      },
    });
  }, []);

  const beatFromContextMenuEvent = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>): number => {
      const rawBeat = pxToBeat(
        pointerXToContentPx(event.clientX, event.currentTarget.getBoundingClientRect().left),
        pixelsPerBeatRef.current,
      );
      return snapBeatForMode(rawBeat, snapModeRef.current, beatsPerBar);
    },
    [beatsPerBar],
  );

  const openLaneContextMenu = useCallback(
    (
      event: ReactMouseEvent<HTMLDivElement>,
      trackIndex: number,
      trackId: TrackId,
    ) => {
      if (event.target !== event.currentTarget) return;
      if (clipDragRef.current || marqueeDragRef.current) return;

      event.preventDefault();
      const track = projectRef.current.tracks[trackIndex];
      if (!track || track.id !== trackId) return;

      const maxBeat = projectEndBeat(projectRef.current.lengthBars, beatsPerBar);
      const beat = Math.min(beatFromContextMenuEvent(event), maxBeat);
      selectTrackOnly(trackId);
      setLaneMenu({
        trackId,
        trackIndex,
        beat,
        x: event.clientX,
        y: event.clientY,
      });
    },
    [beatFromContextMenuEvent, beatsPerBar, selectTrackOnly],
  );

  const handleSpacerContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      if (event.target !== event.currentTarget) return;
      const trackIndex = resolveTrackIndexFromClientY(event.clientY);
      if (trackIndex === null) return;
      const track = projectRef.current.tracks[trackIndex];
      if (!track) return;
      openLaneContextMenu(event, trackIndex, track.id);
    },
    [openLaneContextMenu, resolveTrackIndexFromClientY],
  );

  const resolveDisplayClip = useCallback(
    (clip: MidiClip | AudioClip): MidiClip | AudioClip => {
      const preview = movePreviewByClipId?.get(clip.id);
      return preview?.clip ?? clip;
    },
    [movePreviewByClipId],
  );

  const handleClipDoubleClick = useCallback(
    (track: Track, clip: MidiClip | AudioClip) => {
      setClipSelection(clip.id, track.id, false);
      onClipOpen?.();
    },
    [onClipOpen, setClipSelection],
  );

  const handleAudioControlKeyDown = useCallback(
    (
      track: Track,
      clip: AudioClip,
      kind: AudioClipControlKind,
      event: ReactKeyboardEvent<HTMLElement>,
    ) => {
      if (clip.locked || isPreviewOnlyClip(storeRef.current, track.id, clip.id)) {
        return;
      }

      const input = parseAudioClipControlKeyboard(
        event.key,
        event.shiftKey,
        kind,
      );
      if (!input) return;

      const currentProject = projectRef.current;
      const maxBeat = projectEndBeat(currentProject.lengthBars, beatsPerBar);
      const snap = snapBeatsForMode(snapModeRef.current, beatsPerBar);
      let sourceDurationBeats: number | null = null;
      const cacheStatus = waveformCache.getStatus(clip.assetPath);
      if (cacheStatus.state === "ready") {
        sourceDurationBeats = audioSourceDurationBeats(
          cacheStatus.entry.durationSeconds,
          currentProject.tempo,
        );
      }

      const options: AudioClipTrimOptions = {
        maxBeat,
        snap,
        sourceDurationBeats,
      };
      const next = applyAudioClipControlKeyboard(kind, clip, input, options);
      if (!next || Object.is(next, clip)) return;

      dispatchRef.current({
        type: "COMMIT_PATCHES",
        patches: [
          {
            type: "replaceAudioClip",
            trackId: track.id,
            clipId: clip.id,
            clip: next,
          },
        ],
      });
    },
    [beatsPerBar],
  );

  const projectMaxBeat = projectEndBeat(project.lengthBars, beatsPerBar);
  const audioSnap = snapBeatsForMode(snapMode, beatsPerBar);
  const waveformCacheNamespace = waveformCache.getNamespace();

  const beginClipDragRef = useRef(beginClipDrag);
  beginClipDragRef.current = beginClipDrag;
  const handleClipDoubleClickRef = useRef(handleClipDoubleClick);
  handleClipDoubleClickRef.current = handleClipDoubleClick;
  const handleAudioControlKeyDownRef = useRef(handleAudioControlKeyDown);
  handleAudioControlKeyDownRef.current = handleAudioControlKeyDown;
  const setClipSelectionRef = useRef(setClipSelection);
  setClipSelectionRef.current = setClipSelection;

  const handleClipPointerDown = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    const action = event.currentTarget.dataset.clipAction;
    if (!action || !isClipDragMode(action)) return;
    if (action !== "move") {
      event.stopPropagation();
    }

    const resolved = resolveClipFromElement(event.currentTarget, projectRef.current.tracks);
    if (!resolved) return;

    const isPreview = isPreviewOnlyClip(
      storeRef.current,
      resolved.track.id,
      resolved.clip.id,
    );
    beginClipDragRef.current(event, resolved.track, resolved.clip, action, isPreview);
  }, []);

  const handleClipDoubleClickEvent = useCallback((event: ReactMouseEvent<HTMLElement>) => {
    event.stopPropagation();
    event.preventDefault();

    const resolved = resolveClipFromElement(event.currentTarget, projectRef.current.tracks);
    if (!resolved) return;
    handleClipDoubleClickRef.current(resolved.track, resolved.clip);
  }, []);

  const handleClipKeyDown = useCallback((event: ReactKeyboardEvent<HTMLElement>) => {
    const action = event.currentTarget.dataset.clipAction;
    if (action && isAudioClipControlKind(action)) {
      const input = parseAudioClipControlKeyboard(event.key, event.shiftKey, action);
      if (!input) return;
      event.preventDefault();
      event.stopPropagation();

      const resolved = resolveClipFromElement(event.currentTarget, projectRef.current.tracks);
      if (!resolved || resolved.track.kind !== "audio") return;
      handleAudioControlKeyDownRef.current(
        resolved.track,
        resolved.clip as AudioClip,
        action,
        event,
      );
      return;
    }

    if (event.target !== event.currentTarget) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();

    const resolved = resolveClipFromElement(event.currentTarget, projectRef.current.tracks);
    if (!resolved) return;
    setClipSelectionRef.current(
      resolved.clip.id,
      resolved.track.id,
      event.shiftKey || event.metaKey || event.ctrlKey,
    );
  }, []);

  return (
    <div
      ref={clipAreaRef}
      className="editor-clip-area"
      style={{
        width: `calc(${totalWidth}px * var(${HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR}, 1))`,
        background: gridBackground,
      }}
      data-marquee-active={marqueeRect ? "true" : "false"}
    >
      {project.tracks.length === 0 && (
        <div className="editor-arrangement-empty" role="status">
          <strong>Start with a track</strong>
          <span>Add a MIDI track, import MIDI, or drop an audio file into the arrangement.</span>
        </div>
      )}
      {viewport.topSpacerHeight > 0 && (
        <div
          key="track-spacer-top"
          className="editor-clip-row-spacer"
          style={{ height: viewport.topSpacerHeight }}
          data-track-spacer="top"
          data-track-index={Math.max(0, viewport.trackIndexRange.startIndex - 1)}
          aria-hidden
          onPointerDown={handleSpacerPointerDown}
          onContextMenu={handleSpacerContextMenu}
        />
      )}
      {project.tracks
        .slice(viewport.trackIndexRange.startIndex, viewport.trackIndexRange.endIndex)
        .map((track, sliceIndex) => {
          const trackIndex = viewport.trackIndexRange.startIndex + sliceIndex;
          const isAudible = isTrackAudible(track, project.tracks);
          const visibleClips = filterClipsInViewport(
            track.clips as readonly (MidiClip | AudioClip)[],
            viewport.beatRange,
            alwaysKeepClipIds,
          );
          const draftRange =
            track.kind === "audio" &&
            audioGenerationDraft?.trackId === track.id
              ? audioGenerationDraft.barRange
              : null;

          return (
            <div
              key={track.id}
              className={`editor-clip-row${isAudible ? "" : " is-inaudible"}`}
              style={{ height: trackRowHeight }}
              data-audible={isAudible ? "true" : "false"}
              onPointerDown={(event) => handleRowPointerDown(event, trackIndex, track.id)}
              onContextMenu={(event) => openLaneContextMenu(event, trackIndex, track.id)}
              role="row"
              data-track-id={track.id}
              data-track-index={trackIndex}
            >
              {draftRange && (
                <AudioGenerationDraftRange
                  draftRange={draftRange}
                  pixelsPerBeat={pixelsPerBeat}
                  beatsPerBar={beatsPerBar}
                  projectLengthBars={project.lengthBars}
                  clipAreaRef={clipAreaRef}
                  onRangeChange={onAudioGenerationDraftRangeChange}
                  onDragComplete={suppressLaneClickAfterDraftDrag}
                />
              )}
              {visibleClips.map((clip) => {
                const isPreview = isPreviewOnlyClip(store, track.id, clip.id);
                const displayClip = resolveDisplayClip(clip);
                const isSelected = selectedClipIdSet.has(clip.id);
                let clipSourceDurationBeats: number | null = null;
                if (track.kind === "audio" && isSelected && !isPreview && !clip.locked) {
                  const audioClip = clip as AudioClip;
                  const cacheStatus = waveformCache.getStatus(audioClip.assetPath);
                  if (cacheStatus.state === "ready") {
                    clipSourceDurationBeats = audioSourceDurationBeats(
                      cacheStatus.entry.durationSeconds,
                      project.tempo,
                    );
                  }
                }

                return (
                  <ClipBlock
                    key={clip.id}
                    clip={displayClip}
                    track={track}
                    isSelected={isSelected}
                    isDragging={movePreviewByClipId?.has(clip.id) ?? false}
                    isPreview={isPreview}
                    isLocked={clip.locked}
                    trackRowHeight={trackRowHeight}
                    pixelsPerBeat={pixelsPerBeat}
                    tempoBpm={project.tempo}
                    cacheNamespace={waveformCacheNamespace}
                    projectMaxBeat={projectMaxBeat}
                    audioSnap={audioSnap}
                    audioSourceDurationBeats={clipSourceDurationBeats}
                    onClipElement={bindClipElement(clip.id)}
                    onClipPointerDown={handleClipPointerDown}
                    onClipDoubleClick={handleClipDoubleClickEvent}
                    onClipKeyDown={handleClipKeyDown}
                  />
                );
              })}
            </div>
          );
        })}
      {viewport.bottomSpacerHeight > 0 && (
        <div
          key="track-spacer-bottom"
          className="editor-clip-row-spacer"
          style={{ height: viewport.bottomSpacerHeight }}
          data-track-spacer="bottom"
          data-track-index={viewport.trackIndexRange.endIndex}
          aria-hidden
          onPointerDown={handleSpacerPointerDown}
          onContextMenu={handleSpacerContextMenu}
        />
      )}
      {laneMenu && (() => {
        const menuTrack = project.tracks[laneMenu.trackIndex];
        if (!menuTrack || menuTrack.id !== laneMenu.trackId) return null;
        return (
          <ClipLaneContextMenu
            menu={laneMenu}
            track={menuTrack}
            beatsPerBar={beatsPerBar}
            projectLengthBars={project.lengthBars}
            selectedBarRange={project.selection.barRange}
            canPasteHere={commands.canPasteAt(laneMenu.beat, laneMenu.trackIndex)}
            onClose={() => setLaneMenu(null)}
            onCreateEmptyMidiRegion={commands.createEmptyMidiRegion}
            onGenerateAudioHere={onGenerateAudioHere}
            onPaste={commands.pasteAt}
            onSelectAll={selectAllClipsOnTrack}
            onSetSelectionBarRange={setSelectionBarRange}
          />
        );
      })()}
      {marqueeRect && (
        <div
          className="editor-clip-marquee"
          style={{
            left: marqueeRect.left,
            top: marqueeRect.top,
            width: marqueeRect.width,
            height: marqueeRect.height,
          }}
          aria-hidden
          data-testid="clip-marquee"
        />
      )}
      <ClipLanePlayhead pixelsPerBeat={pixelsPerBeat} />
      <span className="sr-only" aria-live="polite">
        {displaySelectedClipIds.length} clip
        {displaySelectedClipIds.length === 1 ? "" : "s"} selected
      </span>
    </div>
  );
}

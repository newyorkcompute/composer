"use client";

import { useCallback, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type RefObject, useLayoutEffect } from "react";
import type { BeatRange, IndexRange } from "@/lib/editor/viewport-window";
import { useClipDrag } from "@/hooks/useClipDrag";
import { useClipMarqueeSelection } from "@/hooks/useClipMarqueeSelection";
import { useArrangementSession, useSetSelectionBarRange } from "@/hooks/useArrangementSession";
import { useArrangementZoom } from "@/hooks/useArrangementZoom";
import { useProjectStoreWithSelection } from "@/hooks/useProjectStore";
import {
  projectEndBeat,
  snapBeatForMode,
  snapBeatsForMode,
  type ClipGroupItem,
} from "@/lib/editor/clip-edit";
import {
  applyAudioClipControlKeyboard,
  parseAudioClipControlKeyboard,
  type AudioClipControlKind,
  type AudioClipTrimOptions,
} from "@/lib/editor/audio-clip-control-keyboard";
import { audioSourceDurationBeats } from "@/lib/editor/audio-clip-edit";
import { waveformCache } from "@/lib/audio/waveform-cache";
import {
  focusClipById,
  setActiveEditingSurface,
} from "@/lib/editor/active-editing-surface";
import { pointerXToContentPx, pxToBeat } from "@/lib/editor/zoom";
import { isPreviewOnlyClip } from "@/lib/project";
import type {
  AudioClip,
  ClipId,
  MidiClip,
  Track,
  TrackId,
} from "@/lib/project";
import {
  applyClipClickSelection,
  buildClipGroupItems,
  findClipOverlappingBeat,
  isAudioClipControlKind,
  isClipDragMode,
  resolveClipFromElement,
  selectionForClipIds,
} from "@/lib/editor/clip-lane-selection";
import { createMenuController } from "@/components/ui/menu";
import type { LaneContextMenuState } from "@/components/editor/ClipLaneContextMenu";
import type { ClipContextMenuState } from "@/components/editor/ClipContextMenu";
import { buildSetClipColorPatches } from "@/lib/editor/clip-color";
import { findTakeFolderForClip } from "@composer/desktop/shared/take-folders";
import { useTakeFolderCompSwipe } from "@/hooks/useTakeFolderCompSwipe";

export function useClipLaneInteraction({
  clipAreaRef,
  onClipOpen,
  viewportBeatRange,
  viewportTrackIndexRange,
}: {
  clipAreaRef: RefObject<HTMLDivElement | null>;
  onClipOpen?: () => void;
  viewportBeatRange: BeatRange;
  viewportTrackIndexRange: IndexRange;
}) {
  const { project, store, dispatch } = useProjectStoreWithSelection();
  const { snapMode } = useArrangementSession();
  const setSelectionBarRange = useSetSelectionBarRange();
  const { pixelsPerBeat, trackRowHeight } = useArrangementZoom();
  const { beatsPerBar } = project.timeSignature;

  const clipDragRef = useRef<unknown | null>(null);
  const suppressLaneClickRef = useRef(false);
  const projectRef = useRef(project);
  useLayoutEffect(() => {
    projectRef.current = project;
  });
  const storeRef = useRef(store);
  useLayoutEffect(() => {
    storeRef.current = store;
  });
  const dispatchRef = useRef(dispatch);
  useLayoutEffect(() => {
    dispatchRef.current = dispatch;
  });
  const pixelsPerBeatRef = useRef(pixelsPerBeat);
  useLayoutEffect(() => {
    pixelsPerBeatRef.current = pixelsPerBeat;
  });
  const trackRowHeightRef = useRef(trackRowHeight);
  useLayoutEffect(() => {
    trackRowHeightRef.current = trackRowHeight;
  });
  const snapModeRef = useRef(snapMode);
  useLayoutEffect(() => {
    snapModeRef.current = snapMode;
  });

  const [laneMenuController] = useState(() =>
    createMenuController<LaneContextMenuState>(),
  );
  const [clipMenuController] = useState(() =>
    createMenuController<ClipContextMenuState>(),
  );

  const clipGroupItems = useMemo(
    () => buildClipGroupItems(project.tracks),
    [project.tracks],
  );

  const suppressLaneClickAfterDraftDrag = useCallback(() => {
    suppressLaneClickRef.current = true;
    window.setTimeout(() => {
      suppressLaneClickRef.current = false;
    }, 0);
  }, []);

  const selectedClipIds = project.selection.clipIds;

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
    [clipAreaRef],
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
  }, [clipAreaRef]);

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
  }, [
    clipAreaRef,
    displaySelectedClipIds,
    movePreviewByClipId,
    viewportBeatRange,
    viewportTrackIndexRange,
  ]);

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

  const buildTakeFolderContextFields = useCallback(
    (track: Track, clipId: ClipId) => {
      const folder = findTakeFolderForClip(track.takeFolders, clipId);
      if (!folder) return {};
      return {
        folderId: folder.id,
        folderExpanded: folder.expanded,
        isActiveTake: folder.activeTakeClipId === clipId,
      };
    },
    [],
  );

  const { tryBeginCompSwipe } = useTakeFolderCompSwipe({
    clipAreaRef,
    dispatch,
    pixelsPerBeat,
    snapMode,
    beatsPerBar,
  });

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

  const openClipContextMenu = useCallback(
    (
      event: ReactMouseEvent,
      track: Track,
      clip: MidiClip | AudioClip,
    ) => {
      event.preventDefault();
      event.stopPropagation();
      setClipSelectionRef.current(
        clip.id,
        track.id,
        event.shiftKey || event.metaKey || event.ctrlKey,
      );
      const anchor =
        event.clientX === 0 &&
        event.clientY === 0 &&
        event.currentTarget instanceof HTMLElement
          ? event.currentTarget
          : { x: event.clientX, y: event.clientY };
      laneMenuController.close({ reason: "imperative" });
      void clipMenuController.open({
        payload: {
          trackId: track.id,
          clipId: clip.id,
          ...buildTakeFolderContextFields(track, clip.id),
        },
        anchor,
        focus: "first",
      });
    },
    [buildTakeFolderContextFields, clipMenuController, laneMenuController],
  );

  const resolveClipForContextMenu = useCallback(
    (
      event: ReactMouseEvent<HTMLDivElement>,
      track: Track,
    ): MidiClip | AudioClip | null => {
      const clipElement = (event.target as HTMLElement | null)?.closest(
        "[data-clip-id]",
      );
      if (clipElement) {
        const resolved = resolveClipFromElement(
          clipElement as HTMLElement,
          projectRef.current.tracks,
        );
        if (resolved?.track.id === track.id) {
          return resolved.clip;
        }
      }

      const maxBeat = projectEndBeat(projectRef.current.lengthBars, beatsPerBar);
      const beat = Math.min(beatFromContextMenuEvent(event), maxBeat);
      return findClipOverlappingBeat(track, beat);
    },
    [beatFromContextMenuEvent, beatsPerBar],
  );

  const openLaneContextMenu = useCallback(
    (
      event: ReactMouseEvent<HTMLDivElement>,
      trackIndex: number,
      trackId: TrackId,
    ) => {
      if (clipDragRef.current || marqueeDragRef.current) return;

      const track = projectRef.current.tracks[trackIndex];
      if (!track || track.id !== trackId) return;

      const clip = resolveClipForContextMenu(event, track);
      if (clip) {
        openClipContextMenu(event, track, clip);
        return;
      }

      if (event.target !== event.currentTarget) return;

      event.preventDefault();
      const maxBeat = projectEndBeat(projectRef.current.lengthBars, beatsPerBar);
      const beat = Math.min(beatFromContextMenuEvent(event), maxBeat);
      selectTrackOnly(trackId);
      const anchor =
        event.clientX === 0 &&
        event.clientY === 0 &&
        event.currentTarget instanceof HTMLElement
          ? event.currentTarget
          : { x: event.clientX, y: event.clientY };
      clipMenuController.close({ reason: "imperative" });
      void laneMenuController.open({
        payload: {
          trackId,
          trackIndex,
          beat,
        },
        anchor,
        focus: "first",
      });
    },
    [
      beatFromContextMenuEvent,
      beatsPerBar,
      clipDragRef,
      clipMenuController,
      laneMenuController,
      marqueeDragRef,
      openClipContextMenu,
      resolveClipForContextMenu,
      selectTrackOnly,
    ],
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

  const setTakeFolderExpanded = useCallback(
    (trackId: TrackId, folderId: string, expanded: boolean) => {
      dispatchRef.current({
        type: "SET_TAKE_FOLDER_EXPANDED",
        trackId,
        folderId,
        expanded,
      });
    },
    [],
  );

  const setTakeFolderActiveTake = useCallback(
    (trackId: TrackId, folderId: string, clipId: ClipId) => {
      dispatchRef.current({
        type: "SET_TAKE_FOLDER_ACTIVE_TAKE",
        trackId,
        folderId,
        clipId,
      });
    },
    [],
  );

  const setClipColor = useCallback(
    (trackId: TrackId, clipId: ClipId, color: string | null) => {
      const patches = buildSetClipColorPatches(
        projectRef.current,
        trackId,
        clipId,
        color,
      );
      if (patches.length === 0) return;
      dispatchRef.current({ type: "COMMIT_PATCHES", patches });
    },
    [],
  );

  const handleClipContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLElement>) => {
      const resolved = resolveClipFromElement(event.currentTarget, projectRef.current.tracks);
      if (!resolved) return;
      openClipContextMenu(event, resolved.track, resolved.clip);
    },
    [openClipContextMenu],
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
          clip.alignment,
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

  const beginClipDragRef = useRef(beginClipDrag);
  useLayoutEffect(() => {
    beginClipDragRef.current = beginClipDrag;
  });
  const handleClipDoubleClickRef = useRef(handleClipDoubleClick);
  useLayoutEffect(() => {
    handleClipDoubleClickRef.current = handleClipDoubleClick;
  });
  const handleAudioControlKeyDownRef = useRef(handleAudioControlKeyDown);
  useLayoutEffect(() => {
    handleAudioControlKeyDownRef.current = handleAudioControlKeyDown;
  });
  const setClipSelectionRef = useRef(setClipSelection);
  useLayoutEffect(() => {
    setClipSelectionRef.current = setClipSelection;
  });

  const handleClipPointerDown = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    const resolved = resolveClipFromElement(event.currentTarget, projectRef.current.tracks);
    if (!resolved) return;

    if (tryBeginCompSwipe(event, resolved.track, resolved.clip)) return;

    const folder = findTakeFolderForClip(
      resolved.track.takeFolders,
      resolved.clip.id,
    );
    if (
      folder?.expanded &&
      folder.activeTakeClipId !== resolved.clip.id &&
      event.button === 0 &&
      !event.shiftKey
    ) {
      dispatchRef.current({
        type: "SET_TAKE_FOLDER_ACTIVE_TAKE",
        trackId: resolved.track.id,
        folderId: folder.id,
        clipId: resolved.clip.id,
      });
    }

    const action = event.currentTarget.dataset.clipAction;
    if (!action || !isClipDragMode(action)) return;
    if (action !== "move") {
      event.stopPropagation();
    }

    const isPreview = isPreviewOnlyClip(
      storeRef.current,
      resolved.track.id,
      resolved.clip.id,
    );
    beginClipDragRef.current(event, resolved.track, resolved.clip, action, isPreview);
  }, [tryBeginCompSwipe]);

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
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
      const resolved = resolveClipFromElement(
        event.currentTarget,
        projectRef.current.tracks,
      );
      if (!resolved) return;
      event.preventDefault();
      event.stopPropagation();
      setClipSelectionRef.current(resolved.clip.id, resolved.track.id, false);
      laneMenuController.close({ reason: "imperative" });
      void clipMenuController.open({
        payload: {
          trackId: resolved.track.id,
          clipId: resolved.clip.id,
          ...buildTakeFolderContextFields(resolved.track, resolved.clip.id),
        },
        anchor: event.currentTarget,
        focus: "first",
      });
      return;
    }
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();

    const resolved = resolveClipFromElement(event.currentTarget, projectRef.current.tracks);
    if (!resolved) return;
    setClipSelectionRef.current(
      resolved.clip.id,
      resolved.track.id,
      event.shiftKey || event.metaKey || event.ctrlKey,
    );
  }, [buildTakeFolderContextFields, clipMenuController, laneMenuController]);

  const projectMaxBeat = projectEndBeat(project.lengthBars, beatsPerBar);
  const audioSnap = snapBeatsForMode(snapMode, beatsPerBar);
  const waveformCacheNamespace = waveformCache.getNamespace();

  return {
    project,
    store,
    dispatch,
    pixelsPerBeat,
    trackRowHeight,
    beatsPerBar,
    laneMenuController,
    clipMenuController,
    setClipColor,
    setTakeFolderExpanded,
    setTakeFolderActiveTake,
    marqueeRect,
    handleRowPointerDown,
    handleSpacerPointerDown,
    handleSpacerContextMenu,
    openLaneContextMenu,
    movePreviewByClipId,
    bindClipElement,
    displaySelectedClipIds,
    selectedClipIdSet,
    alwaysKeepClipIds,
    resolveDisplayClip,
    handleClipPointerDown,
    handleClipDoubleClickEvent,
    handleClipContextMenu,
    handleClipKeyDown,
    suppressLaneClickAfterDraftDrag,
    selectAllClipsOnTrack,
    projectMaxBeat,
    audioSnap,
    waveformCacheNamespace,
  };
}

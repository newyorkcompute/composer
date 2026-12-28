"use client";

import { barBeats } from "@composer/song/time-signature";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { audioEngine } from "@/lib/audio/audio-engine";
import {
  buildClipDeletePatches,
  buildClipGroupMovePatches,
  buildDuplicateClipPatches,
  buildEmptyMidiClipPatch,
  buildPasteClipPatches,
  canPasteClipClipboardAt,
  extendProjectPatches,
  normalizeClipsForClipboard,
  projectEndBeat,
  snapBeatForwardForMode,
  snapBeatForMode,
  snapBeatsForMode,
  CLIP_SNAP_BEATS,
  type ClipClipboard,
  type ClipGroupItem,
  type SnapMode,
} from "@composer/song/clip-edit";
import {
  domElementToEditorKeyboardNode,
  shouldHandleArrangementClipKey,
} from "@/lib/editor/editor-history-shortcut";
import { buildClipGroupItems, selectionForClipIds } from "@/lib/editor/clip-lane-selection";
import { buildSplitClipsPatches, resolveClipGroupItems } from "@/lib/editor/clip-group";
import { getActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import {
  createClipId,
  createNoteId,
  isPreviewOnlyClip,
  MAX_PROJECT_BARS,
  type Project,
  type ProjectPatch,
  type Selection,
  type TrackId,
} from "@composer/song";
import { useArrangementSession } from "./useArrangementSession";
import { clipsToJoin } from "./useJoinAndBounce";
import { useProjectStore } from "./useProjectStore";

function editableSelectedItems(items: readonly ClipGroupItem[]): ClipGroupItem[] {
  return items.filter((item) => !item.clip.locked);
}

function duplicateAnchor(
  items: readonly ClipGroupItem[],
  snapMode: ReturnType<typeof useArrangementSession>["snapMode"],
  beatsPerBar: number,
): { anchorBeat: number; anchorTrackIndex: number } {
  let maxEndBeat = -Infinity;
  let anchorTrackIndex = Infinity;
  for (const item of items) {
    maxEndBeat = Math.max(
      maxEndBeat,
      item.clip.startBeat + item.clip.durationBeats,
    );
    anchorTrackIndex = Math.min(anchorTrackIndex, item.trackIndex);
  }
  return {
    anchorBeat: snapBeatForwardForMode(maxEndBeat, snapMode, beatsPerBar),
    anchorTrackIndex,
  };
}

function pasteAnchorTrackIndex(
  project: Project,
  selectedItems: readonly ClipGroupItem[],
): number {
  if (selectedItems.length > 0) {
    return Math.min(...selectedItems.map((item) => item.trackIndex));
  }
  const selectedTrackId = project.selection.trackIds[0];
  if (selectedTrackId) {
    const index = project.tracks.findIndex((track) => track.id === selectedTrackId);
    if (index >= 0) return index;
  }
  return 0;
}

/** Reads playhead beat from the engine at action time (no React subscription). */
export function resolveSplitBeatAtActionTime(
  snapMode: SnapMode,
  beatsPerBar: number,
): number {
  return snapBeatForMode(
    audioEngine.getCurrentBeat(),
    snapMode,
    beatsPerBar,
  );
}

/** Copies may land after the end of the project, which then grows to hold them. */
function withRoomForClips(
  project: Project,
  patches: readonly ProjectPatch[],
): ProjectPatch[] {
  const ends = patches.flatMap((patch) =>
    patch.type === "addMidiClip" || patch.type === "addAudioClip"
      ? [patch.clip.startBeat + patch.clip.durationBeats]
      : [],
  );
  return [...extendProjectPatches(project, Math.max(0, ...ends)), ...patches];
}

interface Nudge {
  steps: 1 | -1;
  by: "grid" | "bar";
}

interface CopiedClips {
  clipboard: ClipClipboard;
  projectGeneration: number;
}

/** `joinClips` makes one clip of the clips on each track. */
export function useArrangementClipCommands(
  joinClips: (items: readonly ClipGroupItem[]) => void | Promise<void>,
) {
  const { project, store, dispatch, projectGeneration } = useProjectStore();
  const { snapMode } = useArrangementSession();
  // Copied clips point at audio files of the project they came from.
  const [copied, setCopied] = useState<CopiedClips | null>(null);
  const clipboard =
    copied && copied.projectGeneration === projectGeneration
      ? copied.clipboard
      : null;

  const beatsPerBar = barBeats(project.timeSignature);
  const maxBeat = projectEndBeat(project.lengthBars, beatsPerBar);
  const maxCopyBeat = projectEndBeat(MAX_PROJECT_BARS, beatsPerBar);
  const { tracks } = project;

  const selectedItems = useMemo(
    () => resolveClipGroupItems(project, store),
    [project, store],
  );
  const editableItems = useMemo(
    () => editableSelectedItems(selectedItems),
    [selectedItems],
  );

  // Split eligibility is checked at action time via audioEngine.getCurrentBeat()
  // so this hook does not subscribe to the 60fps playhead (which would re-render EditorApp).
  const canCopy = selectedItems.length > 0;
  const canPaste = clipboard !== null;
  const canDuplicate = selectedItems.length > 0;
  const canDelete = editableItems.length > 0;
  const canSplit = editableItems.length > 0;
  const canJoin = clipsToJoin(project, editableItems).length > 0;

  const copy = useCallback(() => {
    const next = normalizeClipsForClipboard(selectedItems);
    if (next) setCopied({ clipboard: next, projectGeneration });
  }, [projectGeneration, selectedItems]);

  const commitAndSelect = useCallback(
    (
      patches: readonly ProjectPatch[],
      selected: Pick<Selection, "clipIds"> & Partial<Pick<Selection, "trackIds">>,
    ) => {
      dispatch({ type: "COMMIT_PATCHES", patches });
      dispatch({
        type: "SET_SELECTION",
        selection: { ...project.selection, ...selected, noteIds: [] },
      });
    },
    [dispatch, project.selection],
  );

  const pasteAt = useCallback((anchorBeat: number, anchorTrackIndex: number) => {
    if (!clipboard) return false;

    const snappedAnchorBeat = snapBeatForMode(anchorBeat, snapMode, beatsPerBar);
    const batch = buildPasteClipPatches({
      clipboard,
      anchorBeat: snappedAnchorBeat,
      anchorTrackIndex,
      destinationTracks: tracks,
      maxBeat: maxCopyBeat,
      createClipId,
      createNoteId,
    });
    if (!batch) return false;

    commitAndSelect(withRoomForClips(project, batch.patches), { clipIds: batch.newClipIds });
    return true;
  }, [
    beatsPerBar,
    clipboard,
    commitAndSelect,
    maxCopyBeat,
    project,
    snapMode,
    tracks,
  ]);

  const canPasteAt = useCallback((anchorBeat: number, anchorTrackIndex: number) => {
    if (!clipboard) return false;

    return canPasteClipClipboardAt({
      clipboard,
      anchorBeat: snapBeatForMode(anchorBeat, snapMode, beatsPerBar),
      anchorTrackIndex,
      destinationTracks: tracks,
      maxBeat: maxCopyBeat,
    });
  }, [beatsPerBar, clipboard, maxCopyBeat, snapMode, tracks]);

  const paste = useCallback(() => {
    const anchorBeat = audioEngine.getCurrentBeat();
    return pasteAt(anchorBeat, pasteAnchorTrackIndex(project, selectedItems));
  }, [pasteAt, project, selectedItems]);

  const createEmptyMidiRegion = useCallback((trackId: TrackId, startBeat: number) => {
    const snappedStartBeat = snapBeatForMode(startBeat, snapMode, beatsPerBar);
    const batch = buildEmptyMidiClipPatch({
      trackId,
      startBeat: snappedStartBeat,
      beatsPerBar,
      maxBeat,
      createClipId,
    });
    if (!batch) return false;

    commitAndSelect(batch.patches, { trackIds: [trackId], clipIds: batch.newClipIds });
    return true;
  }, [beatsPerBar, commitAndSelect, maxBeat, snapMode]);

  const duplicate = useCallback(() => {
    if (selectedItems.length === 0) return;

    const { anchorBeat, anchorTrackIndex } = duplicateAnchor(
      selectedItems,
      snapMode,
      beatsPerBar,
    );
    const batch = buildDuplicateClipPatches({
      items: selectedItems,
      anchorBeat,
      anchorTrackIndex,
      destinationTracks: tracks,
      maxBeat: maxCopyBeat,
      createClipId,
      createNoteId,
    });
    if (!batch) return;

    commitAndSelect(withRoomForClips(project, batch.patches), { clipIds: batch.newClipIds });
  }, [
    beatsPerBar,
    commitAndSelect,
    maxCopyBeat,
    project,
    selectedItems,
    snapMode,
    tracks,
  ]);

  const deleteClips = useCallback(() => {
    if (editableItems.length === 0) return;

    const { patches, removedClipIds } = buildClipDeletePatches(editableItems);
    if (patches.length === 0) return;

    const removedClipIdSet = new Set(removedClipIds);
    commitAndSelect(patches, {
      clipIds: project.selection.clipIds.filter((id) => !removedClipIdSet.has(id)),
    });
  }, [commitAndSelect, editableItems, project.selection.clipIds]);

  /** Locked clips stay, so they are not copied either. */
  const cut = useCallback(() => {
    const next = normalizeClipsForClipboard(editableItems);
    if (!next) return;
    setCopied({ clipboard: next, projectGeneration });
    deleteClips();
  }, [deleteClips, editableItems, projectGeneration]);

  const selectAll = useCallback(() => {
    const clipIds = buildClipGroupItems(tracks)
      .filter(({ trackId, clip }) => !isPreviewOnlyClip(store, trackId, clip.id))
      .map(({ clip }) => clip.id);
    dispatch({
      type: "SET_SELECTION",
      selection: { ...project.selection, ...selectionForClipIds(tracks, clipIds) },
    });
  }, [dispatch, project.selection, store, tracks]);

  /** Whether the arrow key held down now has moved the clips, so that one undo takes it all back. */
  const nudgedWhileHeldRef = useRef(false);

  const nudge = useCallback(
    ({ steps, by }: Nudge, isKeyHeld: boolean) => {
      if (!isKeyHeld) nudgedWhileHeldRef.current = false;
      const stepBeats =
        by === "bar" ? beatsPerBar : (snapBeatsForMode(snapMode, beatsPerBar) ?? CLIP_SNAP_BEATS);
      const patches = buildClipGroupMovePatches(editableItems, steps * stepBeats, maxBeat, null);
      if (!patches) return;
      dispatch({
        type: "COMMIT_PATCHES",
        patches,
        joinsLastEdit: nudgedWhileHeldRef.current,
      });
      nudgedWhileHeldRef.current = true;
    },
    [beatsPerBar, dispatch, editableItems, maxBeat, snapMode],
  );

  const split = useCallback(() => {
    const splitBeat = resolveSplitBeatAtActionTime(snapMode, beatsPerBar);
    const { patches, newClipIds } = buildSplitClipsPatches(editableItems, splitBeat);
    if (patches.length === 0) return;

    commitAndSelect(patches, { clipIds: newClipIds });
  }, [beatsPerBar, commitAndSelect, editableItems, snapMode]);

  const join = useCallback(() => void joinClips(editableItems), [editableItems, joinClips]);

  const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented) return;

    const action = shouldHandleArrangementClipKey({
      key: event.key,
      metaKey: event.metaKey,
      ctrlKey: event.ctrlKey,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      repeat: event.repeat,
      target: domElementToEditorKeyboardNode(
        event.target instanceof Element ? event.target : null,
      ),
      activeEditingSurface: getActiveEditingSurface(),
      hasTextSelection: window.getSelection()?.isCollapsed === false,
      hasCopySelection: canCopy,
      hasClipboard: canPaste,
      canDuplicate,
      hasEditableSelection: canDelete,
      canSplit,
      canJoin,
    });
    if (!action) return;

    event.preventDefault();
    const run: Record<typeof action, () => void> = {
      "select-all": selectAll,
      cut,
      copy,
      paste,
      duplicate,
      delete: deleteClips,
      split,
      join,
      "nudge-earlier": () => nudge({ steps: -1, by: "grid" }, event.repeat),
      "nudge-later": () => nudge({ steps: 1, by: "grid" }, event.repeat),
      "nudge-bar-earlier": () => nudge({ steps: -1, by: "bar" }, event.repeat),
      "nudge-bar-later": () => nudge({ steps: 1, by: "bar" }, event.repeat),
    };
    run[action]();
  });

  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  return {
    cut,
    copy,
    paste,
    pasteAt,
    canPasteAt,
    createEmptyMidiRegion,
    duplicate,
    deleteClips,
    split,
    join,
    canCopy,
    canPaste,
    canDuplicate,
    canDelete,
    canSplit,
    canJoin,
  };
}

export type ArrangementClipCommands = ReturnType<typeof useArrangementClipCommands>;

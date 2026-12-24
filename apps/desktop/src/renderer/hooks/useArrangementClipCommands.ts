"use client";

import { barBeats } from "@composer/desktop/shared/time-signature";
import { useCallback, useEffect, useMemo, useRef, useState, useLayoutEffect } from "react";
import { playbackEngine } from "@/lib/audio/playback-engine";
import {
  buildAudioSplitPatches,
  buildClipDeletePatches,
  buildDuplicateClipPatches,
  buildEmptyMidiClipPatch,
  buildMidiSplitPatches,
  buildPasteClipPatches,
  canPasteClipClipboardAt,
  normalizeClipsForClipboard,
  projectEndBeat,
  snapBeatForwardForMode,
  snapBeatForMode,
  type ClipClipboard,
  type ClipGroupItem,
  type DestinationTrackRef,
  type SnapMode,
} from "@/lib/editor/clip-edit";
import {
  domElementToEditorKeyboardNode,
  shouldHandleArrangementClipKey,
} from "@/lib/editor/editor-history-shortcut";
import { getActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import {
  createClipId,
  createNoteId,
  isPreviewOnlyClip,
  type AudioClip,
  type ClipId,
  type MidiClip,
  type Project,
  type ProjectPatch,
  type ProjectStore,
  type TrackId,
} from "@/lib/project";
import { useArrangementSession } from "./useArrangementSession";
import { useProjectStore } from "./useProjectStore";

const EPSILON = 1e-6;

function buildSelectedClipGroupItems(
  project: Project,
  store: ProjectStore,
): ClipGroupItem[] {
  const selectedIds = new Set(project.selection.clipIds);
  if (selectedIds.size === 0) return [];

  const items: ClipGroupItem[] = [];
  project.tracks.forEach((track, trackIndex) => {
    const clips =
      track.kind === "midi"
        ? track.clips
        : track.kind === "audio"
          ? track.clips
          : [];
    for (const clip of clips) {
      if (!selectedIds.has(clip.id)) continue;
      if (isPreviewOnlyClip(store, track.id, clip.id)) continue;
      items.push({
        kind: track.kind,
        trackId: track.id,
        trackIndex,
        clip,
      });
    }
  });
  return items;
}

function editableSelectedItems(items: readonly ClipGroupItem[]): ClipGroupItem[] {
  return items.filter((item) => !item.clip.locked);
}

function destinationTracks(project: Project): DestinationTrackRef[] {
  return project.tracks.map((track) => ({
    id: track.id,
    kind: track.kind,
  }));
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

function buildSplitPatches(
  items: readonly ClipGroupItem[],
  splitBeat: number,
): { patches: ProjectPatch[]; newClipIds: ClipId[] } {
  const patches: ProjectPatch[] = [];
  const newClipIds: ClipId[] = [];

  for (const item of items) {
    if (item.clip.locked) continue;

    const clipEnd = item.clip.startBeat + item.clip.durationBeats;
    if (
      splitBeat <= item.clip.startBeat + EPSILON ||
      splitBeat >= clipEnd - EPSILON
    ) {
      continue;
    }

    const splitPatches =
      item.kind === "midi"
        ? buildMidiSplitPatches(
            item.trackId,
            item.clip as MidiClip,
            splitBeat,
            { createClipId, createNoteId },
          )
        : buildAudioSplitPatches(
            item.trackId,
            item.clip as AudioClip,
            splitBeat,
            createClipId,
          );

    if (!splitPatches) continue;

    patches.push(...splitPatches);
    for (const patch of splitPatches) {
      if (patch.type === "addMidiClip" || patch.type === "addAudioClip") {
        newClipIds.push(patch.clip.id);
      }
    }
  }

  return { patches, newClipIds };
}

/** Reads playhead beat from the engine at action time (no React subscription). */
export function resolveSplitBeatAtActionTime(
  snapMode: SnapMode,
  beatsPerBar: number,
): number {
  return snapBeatForMode(
    playbackEngine.getCurrentBeat(),
    snapMode,
    beatsPerBar,
  );
}

export function splitEligibleItems(
  items: readonly ClipGroupItem[],
  splitBeat: number,
): ClipGroupItem[] {
  return items.filter((item) => {
    if (item.clip.locked) return false;
    const clipEnd = item.clip.startBeat + item.clip.durationBeats;
    return (
      splitBeat > item.clip.startBeat + EPSILON &&
      splitBeat < clipEnd - EPSILON
    );
  });
}

interface CopiedClips {
  clipboard: ClipClipboard;
  projectGeneration: number;
}

export function useArrangementClipCommands() {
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
  const tracks = useMemo(() => destinationTracks(project), [project]);

  const selectedItems = useMemo(
    () => buildSelectedClipGroupItems(project, store),
    [project, store],
  );
  const editableItems = useMemo(
    () => editableSelectedItems(selectedItems),
    [selectedItems],
  );

  // Split eligibility is checked at action time via playbackEngine.getCurrentBeat()
  // so this hook does not subscribe to the 60fps playhead (which would re-render EditorApp).
  const canCopy = selectedItems.length > 0;
  const canPaste = clipboard !== null;
  const canDuplicate = selectedItems.length > 0;
  const canDelete = editableItems.length > 0;
  const canSplit = editableItems.length > 0;

  const copy = useCallback(() => {
    const next = normalizeClipsForClipboard(selectedItems);
    if (next) setCopied({ clipboard: next, projectGeneration });
  }, [projectGeneration, selectedItems]);

  const pasteAt = useCallback((anchorBeat: number, anchorTrackIndex: number) => {
    if (!clipboard) return false;

    const snappedAnchorBeat = snapBeatForMode(anchorBeat, snapMode, beatsPerBar);
    const batch = buildPasteClipPatches({
      clipboard,
      anchorBeat: snappedAnchorBeat,
      anchorTrackIndex,
      destinationTracks: tracks,
      maxBeat,
      createClipId,
      createNoteId,
    });
    if (!batch) return false;

    dispatch({ type: "COMMIT_PATCHES", patches: batch.patches });
    dispatch({
      type: "SET_SELECTION",
      selection: {
        ...project.selection,
        clipIds: batch.newClipIds,
        noteIds: [],
      },
    });
    return true;
  }, [
    beatsPerBar,
    clipboard,
    dispatch,
    maxBeat,
    project.selection,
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
      maxBeat,
    });
  }, [beatsPerBar, clipboard, maxBeat, snapMode, tracks]);

  const paste = useCallback(() => {
    const anchorBeat = playbackEngine.getCurrentBeat();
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

    dispatch({ type: "COMMIT_PATCHES", patches: batch.patches });
    dispatch({
      type: "SET_SELECTION",
      selection: {
        ...project.selection,
        trackIds: [trackId],
        clipIds: batch.newClipIds,
        noteIds: [],
      },
    });
    return true;
  }, [beatsPerBar, dispatch, maxBeat, project.selection, snapMode]);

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
      maxBeat,
      createClipId,
      createNoteId,
    });
    if (!batch) return;

    dispatch({ type: "COMMIT_PATCHES", patches: batch.patches });
    dispatch({
      type: "SET_SELECTION",
      selection: {
        ...project.selection,
        clipIds: batch.newClipIds,
        noteIds: [],
      },
    });
  }, [
    beatsPerBar,
    dispatch,
    maxBeat,
    project.selection,
    selectedItems,
    snapMode,
    tracks,
  ]);

  const deleteClips = useCallback(() => {
    if (editableItems.length === 0) return;

    const { patches, removedClipIds } = buildClipDeletePatches(editableItems);
    if (patches.length === 0) return;

    const removedClipIdSet = new Set(removedClipIds);
    dispatch({ type: "COMMIT_PATCHES", patches });
    dispatch({
      type: "SET_SELECTION",
      selection: {
        ...project.selection,
        clipIds: project.selection.clipIds.filter(
          (id) => !removedClipIdSet.has(id),
        ),
        noteIds: [],
      },
    });
  }, [dispatch, editableItems, project.selection]);

  const split = useCallback(() => {
    const splitBeat = resolveSplitBeatAtActionTime(snapMode, beatsPerBar);
    const items = splitEligibleItems(editableItems, splitBeat);
    const { patches, newClipIds } = buildSplitPatches(items, splitBeat);
    if (patches.length === 0) return;

    dispatch({ type: "COMMIT_PATCHES", patches });
    dispatch({
      type: "SET_SELECTION",
      selection: {
        ...project.selection,
        clipIds: newClipIds,
        noteIds: [],
      },
    });
  }, [beatsPerBar, dispatch, editableItems, project.selection, snapMode]);

  const commandStateRef = useRef({
    canCopy,
    canPaste,
    canDuplicate,
    canDelete,
    canSplit,
    copy,
    paste,
    pasteAt,
    canPasteAt,
    createEmptyMidiRegion,
    duplicate,
    deleteClips,
    split,
  });
  useLayoutEffect(() => {
    commandStateRef.current = {
      canCopy,
      canPaste,
      canDuplicate,
      canDelete,
      canSplit,
      copy,
      paste,
      pasteAt,
      canPasteAt,
      createEmptyMidiRegion,
      duplicate,
      deleteClips,
      split,
    };
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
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
        hasCopySelection: commandStateRef.current.canCopy,
        hasClipboard: canPaste,
        canDuplicate: commandStateRef.current.canDuplicate,
        canDelete: commandStateRef.current.canDelete,
        canSplit: commandStateRef.current.canSplit,
      });
      if (!action) return;

      event.preventDefault();
      const commands = commandStateRef.current;
      switch (action) {
        case "copy":
          commands.copy();
          break;
        case "paste":
          commands.paste();
          break;
        case "duplicate":
          commands.duplicate();
          break;
        case "delete":
          commands.deleteClips();
          break;
        case "split":
          commands.split();
          break;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canPaste]);

  return {
    copy,
    paste,
    pasteAt,
    canPasteAt,
    createEmptyMidiRegion,
    duplicate,
    deleteClips,
    split,
    canCopy,
    canPaste,
    canDuplicate,
    canDelete,
    canSplit,
  };
}

export type ArrangementClipCommands = ReturnType<typeof useArrangementClipCommands>;

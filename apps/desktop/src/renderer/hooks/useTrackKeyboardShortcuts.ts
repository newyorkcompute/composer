"use client";

import { useEffect } from "react";
import {
  getActiveEditingSurface,
  setActiveEditingSurface,
} from "@/lib/editor/active-editing-surface";
import { arrangementRows, rowOfTrack } from "@/lib/editor/arrangement-rows";
import { toggleAutomationView } from "@/lib/editor/automation-lane-ui-store";
import { domElementToEditorKeyboardNode } from "@/lib/editor/editor-history-shortcut";
import {
  resolveExtendedTrackSelection,
  resolveNextTrackIndex,
  shouldHandleArrangementTrackKey,
} from "@/lib/editor/track-keyboard-shortcut";
import { selectionAfterClearingTrackSelection } from "@/lib/editor/track-selection-outside-click";
import { useProjectStore } from "./useProjectStore";

interface UseTrackKeyboardShortcutsOptions {
  onTrackSelected?: (rowIndex: number) => void;
}

export function useTrackKeyboardShortcuts(
  options: UseTrackKeyboardShortcutsOptions = {},
): void {
  const { project, dispatch } = useProjectStore();
  const { onTrackSelected } = options;

  useEffect(() => {
    const rows = arrangementRows(project);
    const trackIds = rows.flatMap((row) => (row.kind === "track" ? [row.track.id] : []));

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;

      const action = shouldHandleArrangementTrackKey({
        key: event.key,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        repeat: event.repeat,
        target: domElementToEditorKeyboardNode(
          event.target instanceof Element ? event.target : null,
        ),
        activeEditingSurface: getActiveEditingSurface(),
        hasTrackSelection: project.selection.trackIds.length > 0,
        hasClipSelection: project.selection.clipIds.length > 0,
        hasNoteSelection: project.selection.noteIds.length > 0,
      });
      if (!action) return;

      if (action === "clear-selection") {
        const nextSelection = selectionAfterClearingTrackSelection(
          project.selection,
        );
        if (!nextSelection) return;

        event.preventDefault();
        dispatch({
          type: "SET_SELECTION",
          selection: nextSelection,
        });
        return;
      }

      if (action === "toggle-automation") {
        event.preventDefault();
        toggleAutomationView(project);
        return;
      }

      if (action === "delete-track") {
        const selectedTrackIdSet = new Set(project.selection.trackIds);
        const selectedTrackIds = [];
        for (const track of project.tracks) {
          if (selectedTrackIdSet.has(track.id)) {
            selectedTrackIds.push(track.id);
          }
        }
        if (selectedTrackIds.length === 0) return;

        event.preventDefault();
        dispatch({ type: "REMOVE_TRACKS", trackIds: selectedTrackIds });
        return;
      }

      if (action === "toggle-mute" || action === "toggle-solo") {
        const selectedTrackIdSet = new Set(project.selection.trackIds);
        const selectedTracks = project.tracks.filter((track) => selectedTrackIdSet.has(track.id));
        if (selectedTracks.length === 0) return;
        const selectedTrackIds = selectedTracks.map(({ id }) => id);

        event.preventDefault();
        if (action === "toggle-mute") {
          dispatch({
            type: "SET_TRACK_MUTE",
            trackIds: selectedTrackIds,
            mute: selectedTracks.some(({ mute }) => !mute),
          });
        } else {
          dispatch({
            type: "SET_CHANNEL_SOLO",
            channelIds: selectedTrackIds,
            solo: selectedTracks.some(({ solo }) => !solo),
          });
        }
        return;
      }

      if (action === "extend-previous" || action === "extend-next") {
        const nextTrackIds = resolveExtendedTrackSelection({
          trackIds,
          selectedTrackIds: project.selection.trackIds,
          direction: action === "extend-next" ? "next" : "previous",
        });
        if (!nextTrackIds) return;

        event.preventDefault();
        setActiveEditingSurface("arrangement");
        dispatch({
          type: "SET_SELECTION",
          selection: {
            ...project.selection,
            trackIds: nextTrackIds,
            clipIds: [],
            noteIds: [],
          },
        });
        const leadRow = rowOfTrack(rows, nextTrackIds[nextTrackIds.length - 1]!);
        if (leadRow !== -1) onTrackSelected?.(leadRow);
        return;
      }

      const trackIndex = resolveNextTrackIndex({
        trackIds,
        selectedTrackIds: project.selection.trackIds,
        direction: action === "select-next" ? "next" : "previous",
      });
      if (trackIndex === null) return;

      const trackId = trackIds[trackIndex];
      if (!trackId) return;

      event.preventDefault();
      setActiveEditingSurface("arrangement");
      dispatch({
        type: "SET_SELECTION",
        selection: {
          ...project.selection,
          trackIds: [trackId],
          clipIds: [],
          noteIds: [],
        },
      });
      onTrackSelected?.(rowOfTrack(rows, trackId));
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dispatch, onTrackSelected, project]);
}

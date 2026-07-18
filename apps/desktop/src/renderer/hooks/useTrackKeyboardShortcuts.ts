"use client";

import { useEffect } from "react";
import {
  getActiveEditingSurface,
  setActiveEditingSurface,
} from "@/lib/editor/active-editing-surface";
import { domElementToEditorKeyboardNode } from "@/lib/editor/editor-history-shortcut";
import {
  resolveNextTrackIndex,
  shouldHandleArrangementTrackKey,
} from "@/lib/editor/track-keyboard-shortcut";
import { selectionAfterClearingTrackSelection } from "@/lib/editor/track-selection-outside-click";
import { useProjectStore } from "./useProjectStore";

interface UseTrackKeyboardShortcutsOptions {
  onTrackSelected?: (trackIndex: number) => void;
}

export function useTrackKeyboardShortcuts(
  options: UseTrackKeyboardShortcutsOptions = {},
): void {
  const { project, dispatch } = useProjectStore();
  const { onTrackSelected } = options;

  useEffect(() => {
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

      if (
        action === "toggle-mute" ||
        action === "toggle-solo" ||
        action === "delete-track"
      ) {
        const selectedTrack = project.tracks.find((track) =>
          project.selection.trackIds.includes(track.id),
        );
        if (!selectedTrack) return;

        event.preventDefault();
        if (action === "delete-track") {
          dispatch({ type: "REMOVE_TRACK", trackId: selectedTrack.id });
        } else if (action === "toggle-mute") {
          dispatch({
            type: "SET_TRACK_MUTE",
            trackId: selectedTrack.id,
            mute: !selectedTrack.mute,
          });
        } else {
          dispatch({
            type: "SET_TRACK_SOLO",
            trackId: selectedTrack.id,
            solo: !selectedTrack.solo,
          });
        }
        return;
      }

      const trackIndex = resolveNextTrackIndex({
        trackIds: project.tracks.map((track) => track.id),
        selectedTrackIds: project.selection.trackIds,
        direction: action === "select-next" ? "next" : "previous",
      });
      if (trackIndex === null) return;

      const track = project.tracks[trackIndex];
      if (!track) return;

      event.preventDefault();
      setActiveEditingSurface("arrangement");
      dispatch({
        type: "SET_SELECTION",
        selection: {
          ...project.selection,
          trackIds: [track.id],
          clipIds: [],
          noteIds: [],
        },
      });
      onTrackSelected?.(trackIndex);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dispatch, onTrackSelected, project]);
}

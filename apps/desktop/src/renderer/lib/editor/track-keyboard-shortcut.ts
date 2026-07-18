import type { EditorEditingSurface } from "./active-editing-surface";
import {
  isEditorTextEntryTarget,
  type EditorKeyboardDomNode,
} from "./editor-history-shortcut";

export type ArrangementTrackAction =
  | "toggle-mute"
  | "toggle-solo"
  | "delete-track"
  | "select-previous"
  | "select-next"
  | "clear-selection";

export type TrackNavigationDirection = "previous" | "next";

export function resolveArrangementTrackAction(input: {
  key: string;
}): ArrangementTrackAction | null {
  const key = input.key.toLowerCase();
  if (key === "m") return "toggle-mute";
  if (key === "s") return "toggle-solo";
  if (input.key === "Delete" || input.key === "Backspace") {
    return "delete-track";
  }
  if (input.key === "ArrowUp") return "select-previous";
  if (input.key === "ArrowDown") return "select-next";
  if (input.key === "Escape") return "clear-selection";
  return null;
}

export function shouldHandleArrangementTrackKey(input: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat: boolean;
  target: EditorKeyboardDomNode | null;
  activeEditingSurface: EditorEditingSurface;
  hasTrackSelection: boolean;
  hasClipSelection: boolean;
  hasNoteSelection: boolean;
}): ArrangementTrackAction | null {
  if (input.activeEditingSurface !== "arrangement") return null;
  if (isEditorTextEntryTarget(input.target)) return null;
  if (input.metaKey || input.ctrlKey || input.altKey || input.shiftKey) {
    return null;
  }

  const action = resolveArrangementTrackAction(input);
  if (!action) return null;

  if (
    action === "delete-track" &&
    (!input.hasTrackSelection ||
      input.hasClipSelection ||
      input.hasNoteSelection ||
      input.repeat)
  ) {
    return null;
  }

  if (
    input.repeat &&
    (action === "toggle-mute" || action === "toggle-solo")
  ) {
    return null;
  }

  return action;
}

function findPrimarySelectedTrackIndex(
  trackIds: readonly string[],
  selectedTrackIds: readonly string[],
): number {
  const selected = new Set(selectedTrackIds);
  for (let index = 0; index < trackIds.length; index++) {
    if (selected.has(trackIds[index]!)) {
      return index;
    }
  }
  return -1;
}

export function resolveNextTrackIndex(input: {
  trackIds: readonly string[];
  selectedTrackIds: readonly string[];
  direction: TrackNavigationDirection;
}): number | null {
  const { trackIds, selectedTrackIds, direction } = input;
  if (trackIds.length === 0) return null;

  const primaryIndex = findPrimarySelectedTrackIndex(trackIds, selectedTrackIds);
  if (primaryIndex === -1) {
    return direction === "next" ? 0 : trackIds.length - 1;
  }

  if (direction === "next") {
    return (primaryIndex + 1) % trackIds.length;
  }
  return (primaryIndex - 1 + trackIds.length) % trackIds.length;
}

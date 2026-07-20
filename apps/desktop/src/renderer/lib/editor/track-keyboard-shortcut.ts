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
  | "extend-previous"
  | "extend-next"
  | "clear-selection";

export type TrackNavigationDirection = "previous" | "next";

export function resolveArrangementTrackAction(input: {
  key: string;
  shiftKey?: boolean;
}): ArrangementTrackAction | null {
  const key = input.key.toLowerCase();
  if (key === "m") return "toggle-mute";
  if (key === "s") return "toggle-solo";
  if (input.key === "Delete" || input.key === "Backspace") {
    return "delete-track";
  }
  if (input.key === "ArrowUp") {
    return input.shiftKey ? "extend-previous" : "select-previous";
  }
  if (input.key === "ArrowDown") {
    return input.shiftKey ? "extend-next" : "select-next";
  }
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
  if (input.metaKey || input.ctrlKey || input.altKey) {
    return null;
  }

  const action = resolveArrangementTrackAction(input);
  if (!action) return null;

  // Shift only combines with arrow keys (range selection).
  if (
    input.shiftKey &&
    action !== "extend-previous" &&
    action !== "extend-next"
  ) {
    return null;
  }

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

/**
 * Extends the current track selection one step up or down (shift+arrow).
 * The last entry of the returned array is the new lead track. Stepping back
 * into an already-selected track shrinks the selection instead of growing it.
 * Returns null when the selection cannot change (no tracks, or at the edge).
 */
export function resolveExtendedTrackSelection(input: {
  trackIds: readonly string[];
  selectedTrackIds: readonly string[];
  direction: TrackNavigationDirection;
}): string[] | null {
  const { trackIds, selectedTrackIds, direction } = input;
  if (trackIds.length === 0) return null;

  const trackIdSet = new Set(trackIds);
  const selected = selectedTrackIds.filter((id) => trackIdSet.has(id));

  // No selection yet: behave like a plain arrow press.
  if (selected.length === 0) {
    const index = direction === "next" ? 0 : trackIds.length - 1;
    return [trackIds[index]!];
  }

  const lead = selected[selected.length - 1]!;
  const leadIndex = trackIds.indexOf(lead);
  const targetIndex = leadIndex + (direction === "next" ? 1 : -1);
  if (targetIndex < 0 || targetIndex >= trackIds.length) return null;

  const targetId = trackIds[targetIndex]!;
  const selectedSet = new Set(selected);

  if (selectedSet.has(targetId)) {
    // Stepping back into the selection: drop the current lead.
    const next = selected.filter((id) => id !== lead && id !== targetId);
    next.push(targetId);
    return next;
  }

  const next = selected.filter((id) => id !== targetId);
  next.push(targetId);
  return next;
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

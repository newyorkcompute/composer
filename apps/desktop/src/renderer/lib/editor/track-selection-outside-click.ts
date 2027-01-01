import type { Selection, TrackId } from "@composer/song";

/** UI that acts on the selection, so pressing it must not clear the selection. */
const SELECTION_SAFE_CHROME = [
  ".editor-piano-roll",
  ".editor-composer",
  ".editor-transport",
  ".editor-software-keyboard",
  ".editor-drum-pads",
  ".editor-ruler-gutter",
  ".editor-arrangement-footer",
  ".editor-clip-action-bar",
  "[role=menu]",
].join(", ");

/** Whether a pointer target lies inside UI that should not clear track selection. */
export function isPointerInsideSelectionSafeChrome(
  target: EventTarget | null,
): boolean {
  if (!target || typeof (target as Element).closest !== "function") {
    return false;
  }
  return Boolean((target as Element).closest(SELECTION_SAFE_CHROME));
}

/** Whether a pointer target lies inside any selected track row (header or clip lane). */
export function isPointerInsideSelectedTracks(
  target: EventTarget | null,
  selectedTrackIds: readonly TrackId[],
): boolean {
  if (
    !target ||
    typeof (target as Element).closest !== "function" ||
    selectedTrackIds.length === 0
  ) {
    return false;
  }

  const element = target as Element;
  for (const trackId of selectedTrackIds) {
    if (element.closest(`[data-track-id="${trackId}"]`)) {
      return true;
    }
  }
  return false;
}

/** Clears track, clip, and note selection while preserving bar range. */
export function selectionAfterClearingTrackSelection(
  selection: Selection,
): Selection | null {
  if (selection.trackIds.length === 0) {
    return null;
  }

  return {
    ...selection,
    trackIds: [],
    clipIds: [],
    noteIds: [],
  };
}

import type { Selection, TrackId } from "@/lib/project";

/** Whether a pointer target lies inside the bottom clip editor panel. */
export function isPointerInsideBottomEditor(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== "function") {
    return false;
  }
  return Boolean((target as Element).closest(".editor-piano-roll"));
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

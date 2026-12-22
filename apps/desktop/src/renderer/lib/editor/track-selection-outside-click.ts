import type { Selection, TrackId } from "@/lib/project";

function isPointerInsideSelector(
  target: EventTarget | null,
  selector: string,
): boolean {
  if (!target || typeof (target as Element).closest !== "function") {
    return false;
  }
  return Boolean((target as Element).closest(selector));
}

/** Whether a pointer target lies inside the bottom clip editor panel. */
export function isPointerInsideBottomEditor(target: EventTarget | null): boolean {
  return isPointerInsideSelector(target, ".editor-piano-roll");
}

/** Whether a pointer target lies inside the right-side Composer chat panel. */
export function isPointerInsideComposerPanel(target: EventTarget | null): boolean {
  return isPointerInsideSelector(target, ".editor-composer");
}

/** Whether a pointer target lies inside the transport bar, such as on Play. */
export function isPointerInsideTransport(target: EventTarget | null): boolean {
  return isPointerInsideSelector(target, ".editor-transport");
}

/** Whether a pointer target lies inside UI that should not clear track selection. */
export function isPointerInsideSelectionSafeChrome(
  target: EventTarget | null,
): boolean {
  return (
    isPointerInsideBottomEditor(target) ||
    isPointerInsideComposerPanel(target) ||
    isPointerInsideTransport(target)
  );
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

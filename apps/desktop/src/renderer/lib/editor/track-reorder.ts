import type { TrackDrop } from "./arrangement-rows";
import type { Project, TrackId } from "@composer/song";
import { reorderProjectTracks, trackIndexInOrder } from "@composer/song/track-order";

/**
 * How many of the other rows a dragged track goes below, from the pointer's Y position in
 * the track scroll viewport. Rows keep their original places while a track is dragged.
 */
export function resolveTrackReorderSlot(
  clientY: number,
  scrollRectTop: number,
  scrollTop: number,
  trackRowHeight: number,
  rowCount: number,
  ownRowIndex: number,
): number {
  if (trackRowHeight <= 0) return 0;

  const y = clientY - scrollRectTop + scrollTop;
  const rowsAbove = Math.min(rowCount, Math.max(0, Math.round(y / trackRowHeight)));
  return ownRowIndex >= 0 && ownRowIndex < rowsAbove ? rowsAbove - 1 : rowsAbove;
}

/** Apply a transient reorder for drag preview without committing. */
export function projectWithTrackReorderPreview(
  project: Project,
  preview: ({ trackId: TrackId } & TrackDrop) | null,
): Project {
  if (!preview) return project;
  const { trackId, toIndex, groupId } = preview;
  const fromIndex = trackIndexInOrder(project.tracks, trackId);
  return reorderProjectTracks(project, fromIndex, toIndex, groupId) ?? project;
}

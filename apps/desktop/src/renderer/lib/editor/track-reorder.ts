import type { TrackDrop } from "./arrangement-rows";
import type { Project, TrackId } from "@composer/song";
import { reorderProjectTracks, trackIndexInOrder } from "@composer/song/track-order";

/**
 * Map a pointer Y position in the track scroll viewport to a stable target
 * row using fixed row slots (original order geometry).
 */
export function resolveTrackReorderTargetIndex(
  clientY: number,
  scrollRectTop: number,
  scrollTop: number,
  trackRowHeight: number,
  rowCount: number,
): number {
  if (rowCount <= 0) return 0;
  if (trackRowHeight <= 0) return 0;

  const y = clientY - scrollRectTop + scrollTop;
  for (let index = 0; index < rowCount; index += 1) {
    const midpoint = (index + 0.5) * trackRowHeight;
    if (y < midpoint) return index;
  }
  return rowCount - 1;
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

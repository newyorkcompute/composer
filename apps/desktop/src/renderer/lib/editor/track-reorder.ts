import type { TrackDrop } from "./arrangement-rows";
import type { Project, TrackId } from "@/lib/project";

/** Reorder tracks top-to-bottom, into a group or out of one. Clips stay on their track. */
export function reorderProjectTracks(
  project: Project,
  fromIndex: number,
  toIndex: number,
  groupId?: string,
): Project | null {
  const { tracks } = project;
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= tracks.length ||
    toIndex >= tracks.length ||
    (fromIndex === toIndex && tracks[fromIndex]!.groupId === groupId)
  ) {
    return null;
  }

  const nextTracks = [...tracks];
  const [moved] = nextTracks.splice(fromIndex, 1);
  if (!moved) return null;
  nextTracks.splice(toIndex, 0, moved.groupId === groupId ? moved : { ...moved, groupId });

  return {
    ...project,
    tracks: nextTracks,
  };
}

export function trackIndexInOrder(
  tracks: readonly { id: TrackId }[],
  trackId: TrackId,
): number {
  return tracks.findIndex((track) => track.id === trackId);
}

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

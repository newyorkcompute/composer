import type { Project, TrackId } from "@/lib/project";

/** Reorder tracks top-to-bottom. Clips stay on their track. */
export function reorderProjectTracks(
  project: Project,
  fromIndex: number,
  toIndex: number,
): Project | null {
  const { tracks } = project;
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= tracks.length ||
    toIndex >= tracks.length ||
    fromIndex === toIndex
  ) {
    return null;
  }

  const nextTracks = [...tracks];
  const [moved] = nextTracks.splice(fromIndex, 1);
  if (!moved) return null;
  nextTracks.splice(toIndex, 0, moved);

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
 * index using fixed row slots (original order geometry).
 */
export function resolveTrackReorderTargetIndex(
  clientY: number,
  scrollRectTop: number,
  scrollTop: number,
  trackRowHeight: number,
  trackCount: number,
): number {
  if (trackCount <= 0) return 0;
  if (trackRowHeight <= 0) return 0;

  const y = clientY - scrollRectTop + scrollTop;
  for (let index = 0; index < trackCount; index += 1) {
    const midpoint = (index + 0.5) * trackRowHeight;
    if (y < midpoint) return index;
  }
  return trackCount - 1;
}

/** Apply a transient reorder for drag preview without committing. */
export function projectWithTrackReorderPreview(
  project: Project,
  trackId: TrackId | null,
  toIndex: number | null,
): Project {
  if (!trackId || toIndex == null) return project;
  const fromIndex = trackIndexInOrder(project.tracks, trackId);
  if (fromIndex < 0 || fromIndex === toIndex) return project;
  return reorderProjectTracks(project, fromIndex, toIndex) ?? project;
}

/**
 * Vertical shift for a row while a track reorder drag is active.
 * Source stays put (floating overlay follows the pointer); neighbors
 * slide to open a drop gap at `toIndex`.
 */
export function trackReorderShiftPx(
  index: number,
  fromIndex: number,
  toIndex: number,
  rowHeight: number,
): number {
  if (rowHeight <= 0 || fromIndex === toIndex || index === fromIndex) return 0;
  if (fromIndex < toIndex) {
    if (index > fromIndex && index <= toIndex) return -rowHeight;
    return 0;
  }
  if (index >= toIndex && index < fromIndex) return rowHeight;
  return 0;
}

/** Content-Y of the drop gap line while reordering tracks. */
export function trackReorderDropIndicatorTopPx(
  toIndex: number,
  rowHeight: number,
): number {
  if (rowHeight <= 0 || toIndex < 0) return 0;
  return toIndex * rowHeight;
}

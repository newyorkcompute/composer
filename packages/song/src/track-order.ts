import type { Project, TrackId } from "./index";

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

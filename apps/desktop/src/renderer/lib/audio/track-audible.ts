import type { Project, Track, TrackGroup } from "@composer/song";

/** Whether a track is heard under standard mute/solo rules. A group's M and S count for its tracks. */
export function isTrackAudible(
  track: Track,
  { tracks, groups }: Pick<Project, "tracks" | "groups">,
): boolean {
  const group = groups.find(({ id }) => id === track.groupId);
  const anySolo = tracks.some((t) => t.solo) || groups.some((g) => g.solo);
  if (anySolo) return track.solo || group?.solo === true;
  return !track.mute && !group?.mute;
}

/** Whether any of its tracks can be heard. */
export function isGroupAudible(
  group: TrackGroup,
  project: Pick<Project, "tracks" | "groups">,
): boolean {
  return project.tracks.some(
    (track) => track.groupId === group.id && isTrackAudible(track, project),
  );
}

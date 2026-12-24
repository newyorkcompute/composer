import type { Project, Track } from "./types";

/** How many colors tracks take turns with. The app draws each as CSS `--track-N`. */
export const TRACK_ACCENT_SLOT_COUNT = 7;

/** Gives a new track the least used color, so the tracks beside it keep theirs. */
export function withNewTrackColor<T extends Track>(tracks: readonly Track[], track: T): T {
  if (track.colorSlot !== undefined) return track;
  const uses = Array.from({ length: TRACK_ACCENT_SLOT_COUNT }, () => 0);
  for (const { colorSlot } of tracks) {
    if (colorSlot !== undefined) uses[colorSlot % TRACK_ACCENT_SLOT_COUNT]! += 1;
  }
  return { ...track, colorSlot: uses.indexOf(Math.min(...uses)) };
}

/**
 * Colors the tracks of a project saved before colors were. Those were shown by
 * each track's place among the sorted ids, so that is the color it keeps.
 */
export function withSavedTrackColors(project: Project): Project {
  if (project.tracks.every((track) => track.colorSlot !== undefined)) return project;
  const sortedIds = project.tracks
    .map((track) => track.id)
    .sort((a, b) => a.localeCompare(b));
  return {
    ...project,
    tracks: project.tracks.map((track) => ({
      ...track,
      colorSlot: track.colorSlot ?? sortedIds.indexOf(track.id) % TRACK_ACCENT_SLOT_COUNT,
    })),
  };
}

import { barBeats } from "@composer/song/time-signature";
import { songEndBeat } from "@composer/song/song-end";
import type { Beat, Project } from "@composer/song";
import type { CycleBeatRange } from "./cycle-range-edit";

/**
 * What the user most likely wants to hear on repeat: the whole bars of the selected
 * clips or, with the playhead in the silence after the song, all of the song.
 */
export function cycleFocusRange(project: Project, playheadBeat: Beat): CycleBeatRange | null {
  const selectedIds = new Set(project.selection.clipIds);
  const selected = project.tracks
    .flatMap((track) => [...track.clips])
    .filter(({ id }) => selectedIds.has(id));
  if (selected.length > 0) {
    const bar = barBeats(project.timeSignature);
    const start = Math.min(...selected.map(({ startBeat }) => startBeat));
    const end = Math.max(...selected.map((clip) => clip.startBeat + clip.durationBeats));
    return {
      startBeat: Math.floor(start / bar + 1e-6) * bar,
      endBeat: Math.ceil(end / bar - 1e-6) * bar,
    };
  }
  const songEnd = songEndBeat(project);
  const hasClips = project.tracks.some(({ clips }) => clips.length > 0);
  return hasClips && playheadBeat >= songEnd ? { startBeat: 0, endBeat: songEnd } : null;
}

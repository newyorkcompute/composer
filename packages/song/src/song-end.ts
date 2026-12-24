import { barBeats } from "./time-signature";
import { barsToBeats } from "./helpers";
import type { Beat, Project } from "./types";

/**
 * The project, ending on the bar line after its last clip. Muted tracks count too,
 * so that stems and the full song come out equally long.
 */
export function endAtLastClip(project: Project): Project {
  const clipEnds = project.tracks.flatMap((track) =>
    track.clips.map(({ startBeat, durationBeats }) => startBeat + durationBeats),
  );
  if (clipEnds.length === 0) return project;
  const lastBar = Math.ceil(
    Math.max(...clipEnds) / barBeats(project.timeSignature) - 1e-6,
  );
  return { ...project, lengthBars: Math.min(project.lengthBars, lastBar) };
}

/** Where `endAtLastClip` ends the song. Without clips, that is the end of the project. */
export function songEndBeat(project: Project): Beat {
  return barsToBeats(endAtLastClip(project).lengthBars, project.timeSignature);
}

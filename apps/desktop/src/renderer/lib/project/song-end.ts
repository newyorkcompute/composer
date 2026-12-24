import { barBeats } from "@composer/desktop/shared/time-signature";
import type { Project } from "./types";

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

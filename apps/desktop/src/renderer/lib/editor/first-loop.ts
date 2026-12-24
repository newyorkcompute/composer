import { EMPTY_PROJECT, type Project, type ProjectPatch } from "@composer/song";
import { readAsSongTempo } from "@composer/listen/loop-tempo";
import type { ImportedLoop } from "@/lib/editor/match-loop-tempo";

/**
 * Gives a song without clips the tempo and key of its first loop, so the loop plays
 * as it was made. A tempo or key that is no longer the default was chosen, and stays.
 */
export function startSongFromLoop(project: Project, loop: ImportedLoop): ProjectPatch[] {
  if (project.tracks.some((track) => track.clips.length > 0)) return [];
  const patches: ProjectPatch[] = [];
  if (project.tempo === EMPTY_PROJECT.tempo) {
    patches.push({ type: "setTempo", tempo: readAsSongTempo(loop.tempo, loop.name).bpm });
  }
  const hasDefaultKey =
    project.key === EMPTY_PROJECT.key && project.scale === EMPTY_PROJECT.scale;
  if (loop.key && hasDefaultKey) {
    const { pitchClass, scale } = loop.key;
    patches.push({
      type: "setKey",
      key: pitchClass,
      scale: scale === "minor" ? "naturalMinor" : "major",
    });
  }
  return patches;
}

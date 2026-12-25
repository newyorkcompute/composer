import type { AudioClip, Project } from "@composer/song";

export function findAudioClipById(
  project: Project,
  clipId: string,
): AudioClip | undefined {
  for (const track of project.tracks) {
    if (track.kind !== "audio") continue;
    const clip = track.clips.find((candidate) => candidate.id === clipId);
    if (clip) return clip;
  }
  return undefined;
}

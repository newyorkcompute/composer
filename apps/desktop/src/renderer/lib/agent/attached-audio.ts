import type { AudioClip, AudioTrack, Project } from "@composer/song";

/**
 * The clip that a message is about, if the user recorded or attached it. Messages can also be about
 * music that Composer made, which shows in the reply that made it.
 */
export function findAttachedAudio(
  { tracks }: Project,
  clipId: string,
): { track: AudioTrack; clip: AudioClip } | null {
  for (const track of tracks) {
    if (track.kind !== "audio") continue;
    const clip = track.clips.find(({ id }) => id === clipId);
    if (clip) return clip.generationMetadata ? null : { track, clip };
  }
  return null;
}

import type { AudioClip, Project } from "@composer/song";
import { isSameData } from "@composer/song/same-data";
import { findAudioClipById } from "@/lib/music/find-audio-clip";

/** Whether notes found in a clip still fit it, since the song can change while Composer listens. */
export function notesStillFit(clip: AudioClip, heardAtTempo: number, now: Project): boolean {
  // Undo swaps in copies, so an unchanged clip can still be another object.
  return now.tempo === heardAtTempo && isSameData(findAudioClipById(now, clip.id), clip);
}

import { isRetimed } from "./clip-timing";
import { sourceDurationForAudioClip } from "./clip-loop";
import type { AudioClip, Beat } from "./types";

const EPSILON = 1e-9;

/** Where the part of the file that a clip plays starts, whichever way it plays. */
export function forwardSourceOffsetBeats(clip: AudioClip): Beat {
  if (clip.reversedFromBeats === undefined) return clip.sourceOffsetBeats;
  const offset =
    clip.reversedFromBeats -
    clip.sourceOffsetBeats -
    sourceDurationForAudioClip(clip);
  return offset > EPSILON ? offset : 0;
}

/**
 * Turn around the audio a clip plays, without moving the clip. Reversing twice
 * restores it. A clip reaching past the end of its file starts with that silence.
 */
export function reverseAudioClip(
  clip: AudioClip,
  fileDurationBeats: Beat | null,
): AudioClip {
  if (clip.reversedFromBeats !== undefined) {
    return {
      ...clip,
      sourceOffsetBeats: forwardSourceOffsetBeats(clip),
      reversedFromBeats: undefined,
    };
  }
  const playedUntil = clip.sourceOffsetBeats + sourceDurationForAudioClip(clip);
  const reversedFromBeats = Math.max(fileDurationBeats ?? 0, playedUntil);
  return {
    ...clip,
    sourceOffsetBeats: reversedFromBeats - playedUntil,
    reversedFromBeats,
  };
}

/** A new take of such a clip would be turned around or repitched too. */
export function isReversedOrRepitched(clip: AudioClip): boolean {
  return clip.reversedFromBeats !== undefined || Boolean(clip.pitchSemitones);
}

/** Whether a clip sounds different from its file, so AI edits of the file would not fit it. */
export function soundsUnlikeItsFile(clip: AudioClip): boolean {
  return isReversedOrRepitched(clip) || isRetimed(clip.timing) || clip.takeParts !== undefined;
}

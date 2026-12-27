import { downsampleMono } from "./mono";
import { findNotes, roundToKey, type HeardNote } from "./pitch-notes";
import { PITCH_SAMPLE_RATE } from "./pitch-track";
import { trackPitch } from "./pitch-tracker";

/** F#1. The pitch model hears nothing lower, but a bass guitar goes down to E1. */
const LOWEST_HEARD_PITCH = 30;

/**
 * The notes of a bass part, from audio at `PITCH_SAMPLE_RATE`. For the lowest notes the
 * model listens again at half the rate, where everything looks an octave higher and twice
 * as fast. It is less exact that way, so only the notes it would otherwise miss are kept.
 */
export function hearBass(samples: Float32Array): HeardNote[] {
  const heard = findNotes(trackPitch(samples));
  const slowed = downsampleMono(samples, PITCH_SAMPLE_RATE, PITCH_SAMPLE_RATE / 2);
  const low = findNotes(trackPitch(slowed))
    .map(({ startSeconds, endSeconds, pitch }) => ({
      startSeconds: startSeconds * 2,
      endSeconds: endSeconds * 2,
      pitch: pitch - 12,
    }))
    .filter(
      (note) =>
        note.pitch < LOWEST_HEARD_PITCH - 0.5 &&
        !heard.some(
          (other) => other.startSeconds < note.endSeconds && note.startSeconds < other.endSeconds,
        ),
    );
  return roundToKey([...heard, ...low].toSorted((a, b) => a.startSeconds - b.startSeconds));
}

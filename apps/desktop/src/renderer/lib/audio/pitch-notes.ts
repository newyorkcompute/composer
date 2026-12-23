import { PITCH_FRAME_SECONDS, type PitchTrack } from "./pitch-track";

/** A pitch must last about this long to become a note of its own. */
const PITCH_HOLD_SECONDS = 0.08;
/** Further off than this, a frame counts the same, so a slip does not end a note. */
const MAX_OFF_PITCH = 2;
/** How far around a frame to look for louder ones, which split a repeated note. */
const DIP_FRAMES = 4;
const DIP_DB = 10 * Math.log10(2);
/** Note pitches are tried in steps of a hundredth of a semitone. */
const STEPS_PER_SEMITONE = 100;

const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11];
/** How much closer, in semitones, a note outside the key must be to be chosen. */
const OUT_OF_KEY_COST = 0.35;
/** Longer notes don't count for more when finding the key. */
const MAX_KEY_WEIGHT_SECONDS = 1;
const TUNINGS = Array.from({ length: 10 }, (_, index) => index / 10 - 0.5);

export interface HeardNote {
  startSeconds: number;
  endSeconds: number;
  /** MIDI pitch, with fractions until {@link roundToKey}. */
  pitch: number;
}

/**
 * Split a pitch track into notes and gaps, at the least total cost of starting notes,
 * frames off their note's pitch, and frames without a clear pitch. Adapted from
 * SwiftF0's `segment_notes`, credited in `assets/swift-f0`.
 */
export function findNotes({ pitches, confidences, loudnessDb }: PitchTrack): HeardNote[] {
  const frameCount = pitches.length;
  const candidates = [
    ...new Set(Array.from(pitches, (pitch) => Math.round(pitch * STEPS_PER_SEMITONE))),
  ].map((step) => step / STEPS_PER_SEMITONE);
  const noteCost = PITCH_HOLD_SECONDS / PITCH_FRAME_SECONDS;

  // For every candidate pitch, the best way to be inside a note of that pitch now.
  const insideCosts = new Float64Array(candidates.length).fill(Infinity);
  const insideStarts = new Int32Array(candidates.length);
  // The note that ends at each frame, where the best way there ends one.
  const endingNotes: ({ startFrame: number; pitch: number } | null)[] = [];
  let bestCost = 0;
  for (let frame = 0; frame < frameCount; frame += 1) {
    const confidence = confidences[frame]!;
    const frameCost = unvoicedCost(confidence) + dipCost(loudnessDb, frame);
    const startCost = bestCost + noteCost;
    let best = 0;
    for (let index = 0; index < candidates.length; index += 1) {
      if (startCost < insideCosts[index]!) {
        insideCosts[index] = startCost;
        insideStarts[index] = frame;
      }
      const offPitch = Math.min(MAX_OFF_PITCH, Math.abs(candidates[index]! - pitches[frame]!));
      insideCosts[index]! += frameCost + confidence * offPitch;
      if (insideCosts[index]! < insideCosts[best]!) best = index;
    }
    const endsNote = insideCosts[best]! < bestCost;
    if (endsNote) bestCost = insideCosts[best]!;
    endingNotes.push(
      endsNote ? { startFrame: insideStarts[best]!, pitch: candidates[best]! } : null,
    );
  }

  const notes: HeardNote[] = [];
  let endFrame = frameCount;
  while (endFrame > 0) {
    const note = endingNotes[endFrame - 1]!;
    if (!note) {
      endFrame -= 1;
      continue;
    }
    notes.push({
      startSeconds: note.startFrame * PITCH_FRAME_SECONDS,
      endSeconds: endFrame * PITCH_FRAME_SECONDS,
      pitch: note.pitch,
    });
    endFrame = note.startFrame;
  }
  return notes.reverse();
}

/** Below zero for a frame that likely has a pitch, so that notes are worth having. */
function unvoicedCost(confidence: number): number {
  const clamped = Math.min(0.99, Math.max(0.01, confidence));
  return -Math.log(clamped / (1 - clamped));
}

function dipCost(loudnessDb: Float32Array, frame: number): number {
  const before = Math.max(...loudnessDb.subarray(Math.max(0, frame - DIP_FRAMES), frame + 1));
  const after = Math.max(...loudnessDb.subarray(frame, frame + DIP_FRAMES + 1));
  return Math.max(0, Math.min(before, after) - loudnessDb[frame]! - DIP_DB);
}

/**
 * Round notes to semitones the way a listener would. People hum a little off, so this
 * finds the tuning and the key that fit best, and leans toward the notes of that key.
 */
export function roundToKey(notes: readonly HeardNote[]): HeardNote[] {
  let best = { cost: Infinity, pitches: [] as number[] };
  for (const tuning of TUNINGS) {
    for (let tonic = 0; tonic < 12; tonic += 1) {
      let cost = 0;
      const pitches = notes.map(({ pitch, startSeconds, endSeconds }) => {
        const rounded = roundPitch(pitch - tuning, tonic);
        cost += rounded.cost * Math.min(MAX_KEY_WEIGHT_SECONDS, endSeconds - startSeconds);
        return rounded.pitch;
      });
      if (cost < best.cost) best = { cost, pitches };
    }
  }
  return notes.map((note, index) => ({ ...note, pitch: best.pitches[index]! }));
}

function roundPitch(pitch: number, tonic: number): { pitch: number; cost: number } {
  const nearest = Math.round(pitch);
  return [nearest - 1, nearest, nearest + 1]
    .map((candidate) => ({
      pitch: candidate,
      cost:
        Math.abs(pitch - candidate) +
        (MAJOR_SCALE.includes((candidate - tonic + 120) % 12) ? 0 : OUT_OF_KEY_COST),
    }))
    .reduce((a, b) => (b.cost < a.cost ? b : a));
}

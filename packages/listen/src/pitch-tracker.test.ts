import { describe, expect, it } from "vitest";
import { findNotes, roundToKey } from "./pitch-notes";
import { PITCH_SAMPLE_RATE } from "./pitch-track";
import { trackPitch } from "./pitch-tracker";

const NOTE_SECONDS = 0.4;
const GAP_SECONDS = 0.05;

/** A voice-like tone with vibrato on each pitch, one after the other. */
function sing(pitches: readonly number[]): Float32Array {
  const noteLength = NOTE_SECONDS * PITCH_SAMPLE_RATE;
  const step = noteLength + GAP_SECONDS * PITCH_SAMPLE_RATE;
  const samples = new Float32Array(step * (pitches.length + 1));
  pitches.forEach((pitch, index) => {
    let phase = 0;
    for (let i = 0; i < noteLength; i += 1) {
      const seconds = i / PITCH_SAMPLE_RATE;
      const wobble = 0.15 * Math.sin(2 * Math.PI * 5.5 * seconds);
      phase += (2 * Math.PI * 440 * 2 ** ((pitch + wobble - 69) / 12)) / PITCH_SAMPLE_RATE;
      const ramp = Math.min(1, seconds / 0.03, (NOTE_SECONDS - seconds) / 0.05);
      let sample = 0;
      for (let overtone = 1; overtone < 6; overtone += 1) {
        sample += Math.sin(overtone * phase) / overtone ** 1.7;
      }
      samples[index * step + i] = 0.2 * ramp * sample;
    }
  });
  return samples;
}

const hear = (samples: Float32Array) => roundToKey(findNotes(trackPitch(samples)));

// The pitch model runs for real here, which can take a second or more a test on a CI runner.
describe("trackPitch", { timeout: 30_000 }, () => {
  it("hears a tune with a repeated note, on time", () => {
    const tune = [60, 64, 64, 62];
    const notes = hear(sing(tune));
    expect(notes.map(({ pitch }) => pitch)).toEqual(tune);
    notes.forEach(({ startSeconds, endSeconds }, index) => {
      const start = index * (NOTE_SECONDS + GAP_SECONDS);
      expect(Math.abs(startSeconds - start)).toBeLessThan(0.05);
      expect(Math.abs(endSeconds - start - NOTE_SECONDS)).toBeLessThan(0.05);
    });
  });

  it("hears the same whether it reads the audio whole or in pieces", () => {
    const samples = sing([60]);
    const whole = trackPitch(samples);
    const pieces = trackPitch(samples, 30);
    whole.pitches.forEach((pitch, frame) => {
      expect(pieces.pitches[frame]).toBeCloseTo(pitch, 4);
      expect(pieces.confidences[frame]).toBeCloseTo(whole.confidences[frame]!, 4);
    });
  });

  it("hears nothing in silence or in a clip too short to have a pitch", () => {
    expect(hear(new Float32Array(PITCH_SAMPLE_RATE))).toEqual([]);
    expect(hear(new Float32Array(100))).toEqual([]);
  });
});

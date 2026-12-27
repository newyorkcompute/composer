import { describe, expect, it } from "vitest";
import { hearBass } from "./hear-bass";
import { PITCH_SAMPLE_RATE } from "./pitch-track";

/** Half-second bass notes with a gap between them. */
function pluck(pitches: readonly number[]): Float32Array {
  const step = 0.6 * PITCH_SAMPLE_RATE;
  const samples = new Float32Array(step * (pitches.length + 1));
  pitches.forEach((pitch, index) => {
    const hertz = 440 * 2 ** ((pitch - 69) / 12);
    for (let i = 0; i < 0.5 * PITCH_SAMPLE_RATE; i += 1) {
      const seconds = i / PITCH_SAMPLE_RATE;
      const fade = Math.min(1, seconds / 0.01, (0.5 - seconds) / 0.05) * Math.exp(-2 * seconds);
      for (let overtone = 1; overtone < 6; overtone += 1) {
        samples[index * step + i]! +=
          (0.3 / overtone) * fade * Math.sin(2 * Math.PI * hertz * overtone * seconds);
      }
    }
  });
  return samples;
}

// The pitch model runs for real here.
describe("hearBass", { timeout: 30_000 }, () => {
  it("hears a bass guitar down to its lowest string", () => {
    const line = [28, 40, 29, 33];
    const notes = hearBass(pluck(line));
    expect(notes.map(({ pitch }) => pitch)).toEqual(line);
    notes.forEach(({ startSeconds }, index) =>
      expect(Math.abs(startSeconds - index * 0.6)).toBeLessThan(0.08),
    );
  });
});

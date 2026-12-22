import { describe, expect, it } from "vitest";
import {
  IncompleteEditError,
  matchEditToOriginal,
  spliceEditedRange,
} from "./splice-edited-range";

const SAMPLE_RATE = 8_000;
const FADE = SAMPLE_RATE * 0.01;

/** Smoothed noise: broadband enough for one clear alignment peak. */
function music(seconds: number, seed: number): Float32Array {
  let state = seed;
  let level = 0;
  return Float32Array.from({ length: seconds * SAMPLE_RATE }, () => {
    // mulberry32: simpler generators correlate across seeds and match by accident.
    state = (state + 0x6d2b79f5) | 0;
    let bits = Math.imul(state ^ (state >>> 15), 1 | state);
    bits = (bits + Math.imul(bits ^ (bits >>> 7), 61 | bits)) ^ bits;
    const noise = ((bits ^ (bits >>> 14)) >>> 0) / 0x80000000 - 1;
    level = level * 0.95 + noise * 0.05;
    return level;
  });
}

function shifted(source: Float32Array, lag: number, gain = 1): Float32Array {
  return source.map((_, index) => (source[index - lag] ?? 0) * gain);
}

function withRange(
  base: Float32Array,
  replacement: Float32Array,
  start: number,
  end: number,
): Float32Array {
  return base.map((value, index) =>
    index >= start && index < end ? replacement[index]! : value,
  );
}

/** Index of the first difference, or -1. Diffing whole buffers is far too slow. */
function firstDifference(
  actual: Float32Array,
  expected: Float32Array,
  from = 0,
  to = expected.length,
): number {
  for (let index = from; index < to; index += 1) {
    if (actual[index] !== expected[index]) return index;
  }
  return -1;
}

describe("spliceEditedRange", () => {
  const original = music(24, 1);
  const replacement = music(24, 99);
  const start = 8 * SAMPLE_RATE;
  const end = 12 * SAMPLE_RATE;
  const range = { sampleRate: SAMPLE_RATE, startMs: 8_000, endMs: 12_000 };
  const target = withRange(original, replacement, start - 8_000, end + 8_000);

  it.each([-600, 0, 1_256])(
    "lines up an edit that runs %i samples late and matches its level",
    (lag) => {
      const edited = [shifted(target, lag, 0.8)];
      const match = matchEditToOriginal({
        original: [original],
        edited,
        ...range,
      });
      expect(match.lag).toBe(lag);
      expect(match.gain).toBeCloseTo(1.25, 2);

      const [output] = spliceEditedRange({
        original: [original],
        edited,
        ...range,
      });
      for (let index = start; index < end - FADE; index += 97) {
        expect(output![index]).toBeCloseTo(replacement[index]!, 2);
      }
    },
  );

  it("keeps every original sample outside the selected range", () => {
    // Lyria also changed everything after the range.
    const drifted = withRange(target, replacement, 20 * SAMPLE_RATE, 24 * SAMPLE_RATE);
    const [output] = spliceEditedRange({
      original: [original],
      edited: [drifted],
      ...range,
    });
    expect(output).toHaveLength(original.length);
    expect(firstDifference(output!, original, 0, start - FADE)).toBe(-1);
    expect(firstDifference(output!, original, end)).toBe(-1);
  });

  it("does not shift or rescale when nothing recognisable matches", () => {
    expect(
      matchEditToOriginal({
        original: [original],
        edited: [music(24, 7)],
        ...range,
      }),
    ).toEqual({ lag: 0, gain: 1 });
  });

  it("keeps the original channel count", () => {
    const mono = spliceEditedRange({
      original: [original],
      edited: [target, target],
      ...range,
    });
    expect(mono).toHaveLength(1);
    const stereo = spliceEditedRange({
      original: [original, original],
      edited: [target],
      ...range,
    });
    expect(stereo).toHaveLength(2);
    expect(firstDifference(stereo[1]!, stereo[0]!)).toBe(-1);
  });

  it("replaces a range that covers the whole source", () => {
    const [output] = spliceEditedRange({
      original: [original],
      edited: [replacement],
      sampleRate: SAMPLE_RATE,
      startMs: 0,
      endMs: 24_000,
    });
    expect(firstDifference(output!, replacement)).toBe(-1);
  });

  it("does not shift a new part when almost nothing else is left to match", () => {
    const syncopated = withRange(original, shifted(original, 1_000), 0, 23 * SAMPLE_RATE);
    expect(
      matchEditToOriginal({
        original: [original],
        edited: [syncopated],
        sampleRate: SAMPLE_RATE,
        startMs: 0,
        endMs: 21_000,
      }),
    ).toEqual({ lag: 0, gain: 1 });
  });

  it("fades into an early edit at the start of the source", () => {
    const loud = original.map(() => 0.5);
    const early = withRange(original, loud, 0, 5 * SAMPLE_RATE);
    const [output] = spliceEditedRange({
      original: [original],
      edited: [shifted(early, -800)],
      sampleRate: SAMPLE_RATE,
      startMs: 0,
      endMs: 4_000,
    });
    expect(output![800]).toBeCloseTo(original[800]!, 5);
    expect(output![800 + FADE / 2]).toBeLessThan(0.4);
    expect(output![800 + FADE]).toBeCloseTo(0.5, 2);
  });

  it("rejects an edit that ends before the selected range does", () => {
    expect(() =>
      spliceEditedRange({
        original: [original],
        edited: [target.slice(0, 10 * SAMPLE_RATE)],
        ...range,
      }),
    ).toThrow(IncompleteEditError);
  });
});

import { describe, expect, it } from "vitest";
import { detectDrums, type Drum } from "./detect-drums";

const SAMPLE_RATE = 44_100;

/** The same "random" noise on every run. */
function noise(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2 ** 31;
    return state / 2 ** 30 - 1;
  };
}

const VOICES: Record<Drum, (seconds: number, random: () => number, before: number) => number> = {
  kick: (t) => Math.sin(2 * Math.PI * (50 * t - 1.5 * Math.exp(-30 * t))) * Math.exp(-9 * t),
  snare: (t, random) =>
    (0.5 * random() + 0.5 * Math.sin(2 * Math.PI * 330 * t)) * Math.exp(-14 * t),
  // The difference between neighbors leaves the high part of the noise.
  hat: (t, random, before) => 0.15 * (random() - before) * Math.exp(-60 * t),
};

function play(hits: [Drum, number][]): Float32Array {
  const end = Math.max(...hits.map(([, seconds]) => seconds)) + 0.5;
  const samples = new Float32Array(Math.round(end * SAMPLE_RATE));
  hits.forEach(([drum, seconds], index) => {
    const start = Math.round(seconds * SAMPLE_RATE);
    const random = noise(index + 1);
    for (let i = 0; i < 0.4 * SAMPLE_RATE; i += 1) {
      samples[start + i]! += 0.5 * VOICES[drum](i / SAMPLE_RATE, random, random());
    }
  });
  return samples;
}

describe("detectDrums", () => {
  it("tells kick, snare and hi-hat apart, and finds them when they sound together", () => {
    const played: [Drum, number][] = [
      ...[0.1, 1.1].map((at): [Drum, number] => ["kick", at]),
      ...[0.6, 1.6].map((at): [Drum, number] => ["snare", at]),
      ...[0.1, 0.35, 0.85, 1.1, 1.35, 1.85].map((at): [Drum, number] => ["hat", at]),
    ];
    const heard = detectDrums(play(played), SAMPLE_RATE);
    for (const drum of ["kick", "snare"] as const) {
      const expected = played.filter(([name]) => name === drum).map(([, at]) => at);
      const times = heard.filter((hit) => hit.drum === drum).map(({ seconds }) => seconds);
      expect(times, drum).toHaveLength(expected.length);
      times.forEach((time, index) => expect(Math.abs(time - expected[index]!)).toBeLessThan(0.03));
    }
    const hats = heard.filter(({ drum }) => drum === "hat").map(({ seconds }) => seconds);
    for (const at of [0.1, 0.35, 0.85, 1.1, 1.35, 1.85]) {
      expect(hats.some((time) => Math.abs(time - at) < 0.03), `hat at ${at}`).toBe(true);
    }
  });

  it("hears nothing in silence", () => {
    expect(detectDrums(new Float32Array(SAMPLE_RATE), SAMPLE_RATE)).toEqual([]);
    expect(detectDrums(new Float32Array(0), SAMPLE_RATE)).toEqual([]);
  });
});

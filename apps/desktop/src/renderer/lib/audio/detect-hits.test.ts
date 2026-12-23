import { describe, expect, it } from "vitest";
import { detectHits } from "./detect-hits";

const SAMPLE_RATE = 44_100;

/** Decaying bursts over an optional held bass note. */
function drums(hitSeconds: readonly number[], bass = 0): Float32Array {
  let seed = 1;
  const noise = () => {
    seed = (seed * 16_807) % 2_147_483_647;
    return (seed / 2_147_483_647) * 2 - 1;
  };
  const samples = Float32Array.from({ length: 2 * SAMPLE_RATE }, (_, i) =>
    bass * Math.sin((2 * Math.PI * 50 * i) / SAMPLE_RATE),
  );
  for (const [index, seconds] of hitSeconds.entries()) {
    const start = Math.round(seconds * SAMPLE_RATE);
    const level = index % 2 === 0 ? 0.8 : 0.1;
    for (let i = start; i < samples.length; i += 1) {
      samples[i]! += level * noise() * Math.exp(-(i - start) / (0.04 * SAMPLE_RATE));
    }
  }
  return samples;
}

function expectCutsJustBefore(cuts: number[], hits: number[]) {
  expect(cuts).toHaveLength(hits.length);
  for (const [index, hit] of hits.entries()) {
    const lead = hit - cuts[index]!;
    expect(lead).toBeGreaterThan(0.002);
    expect(lead).toBeLessThan(0.005);
  }
}

describe("detectHits", () => {
  const hits = [0.25, 0.5, 0.75, 1.013, 1.5];

  it("cuts just ahead of loud and quiet hits", () => {
    expectCutsJustBefore(detectHits(drums(hits), SAMPLE_RATE), hits);
  });

  it("finds hits over a held bass note", () => {
    expectCutsJustBefore(detectHits(drums(hits, 0.4), SAMPLE_RATE), hits);
  });

  it("finds none in a held note or silence", () => {
    // The note's own start is the start of the file, which needs no cut.
    const held = drums([], 0.8).subarray(SAMPLE_RATE / 2);
    expect(detectHits(held, SAMPLE_RATE).filter((hit) => hit > 0.05)).toEqual([]);
    expect(detectHits(new Float32Array(SAMPLE_RATE), SAMPLE_RATE)).toEqual([]);
    expect(detectHits(new Float32Array(0), SAMPLE_RATE)).toEqual([]);
  });
});

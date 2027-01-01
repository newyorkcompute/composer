import { describe, expect, it } from "vitest";
import { cutLayer } from "./cut-layer";

// Small on purpose: matching is slow under coverage on CI.
const SAMPLE_RATE = 24_000;
const LENGTH = 2 * SAMPLE_RATE;

function noise(length: number, seed: number): Float32Array {
  let state = seed;
  let smooth = 0;
  return Float32Array.from({ length }, () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    smooth = smooth * 0.9 + (state / 0x7fffffff) * 0.1;
    return smooth;
  });
}

function delay(samples: Float32Array, by: number): Float32Array {
  const result = new Float32Array(samples.length + Math.max(0, by));
  if (by >= 0) result.set(samples, by);
  else result.set(samples.subarray(-by));
  return result;
}

function decode(wav: Uint8Array): Float32Array {
  const pcm = new Int16Array(wav.slice(44).buffer);
  return Float32Array.from(pcm, (sample) => sample / 32_768);
}

function clickAt(position: number): Float32Array {
  const layer = new Float32Array(LENGTH + SAMPLE_RATE);
  layer[position] = 0.5;
  return layer;
}

const loudest = (samples: Float32Array) =>
  samples.reduce(
    (best, sample, index) =>
      Math.abs(sample) > Math.abs(samples[best]!) ? index : best,
    0,
  );

describe("cutLayer", () => {
  const mix = noise(LENGTH, 7);
  const cut = (arrangement: Float32Array, layer: Float32Array) =>
    cutLayer({
      mix: [mix],
      arrangement: [arrangement],
      layer: [layer],
      sampleRate: SAMPLE_RATE,
      length: LENGTH,
    });

  it.each([0, 720, -480, 3_765])(
    "moves a layer that runs %i samples late back onto the beat",
    (late) => {
      const result = cut(delay(mix, late), clickAt(SAMPLE_RATE + late));
      const samples = decode(result.wav);
      expect(result.timingConfirmed).toBe(true);
      expect(samples).toHaveLength(LENGTH);
      expect(loudest(samples)).toBe(SAMPLE_RATE);
    },
  );

  it("turns a part that comes alone down to the mix, and trusts one as long as the mix", () => {
    const alone = (layer: Float32Array, over = mix) =>
      cutLayer({ mix: [over], layer: [layer], sampleRate: SAMPLE_RATE, length: LENGTH });
    const loud = alone(mix.map((sample) => sample * 2));
    expect(loud.timingConfirmed).toBe(true);
    expect(decode(loud.wav)[SAMPLE_RATE]).toBeCloseTo(mix[SAMPLE_RATE]!, 3);

    const faint = mix.map((sample) => sample / 10_000);
    expect(Math.max(...decode(alone(mix, faint).wav))).toBeLessThan(0.01);
    expect(alone(mix, faint).silentEndSeconds).toBeCloseTo(loud.silentEndSeconds, 3);

    const quiet = mix.map((sample) => sample / 2);
    expect(decode(alone(quiet).wav)[SAMPLE_RATE]).toBeCloseTo(quiet[SAMPLE_RATE]!, 3);
    expect(alone(mix.slice(0, LENGTH / 2)).timingConfirmed).toBe(false);
  });

  it("leaves the timing alone and says so when nothing matches", () => {
    const result = cut(noise(LENGTH, 99), clickAt(SAMPLE_RATE));
    expect(result.timingConfirmed).toBe(false);
    expect(loudest(decode(result.wav))).toBe(SAMPLE_RATE);
  });

  it("does not trust a match when two offsets fit equally well", () => {
    const late = delay(mix, 2_400);
    const twice = mix.map((sample, index) => sample + late[index]!);
    expect(cut(twice, clickAt(SAMPLE_RATE)).timingConfirmed).toBe(false);
  });

  it("fades in from the first copied sample when the layer starts early", () => {
    const late = -480;
    const constant = new Float32Array(LENGTH + SAMPLE_RATE).fill(0.5);
    const result = cut(delay(mix, late), constant);
    const samples = decode(result.wav);
    const start = -late;
    expect(result.timingConfirmed).toBe(true);
    expect(samples[start - 1]).toBe(0);
    expect(samples[start]).toBe(0);
    expect(samples[start + 60]!).toBeCloseTo(0.25, 2);
    expect(samples[start + 120]!).toBeCloseTo(0.5, 2);
  });

  it("rejects a silent layer", () => {
    expect(() => cut(mix, new Float32Array(LENGTH))).toThrow(/silent/);
  });
});

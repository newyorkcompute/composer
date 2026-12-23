import { describe, expect, it } from "vitest";
import { LIMITER_CEILING, limitChannels, LookaheadLimiter } from "./lookahead-limiter";

const SAMPLE_RATE = 44_100;

function sine(level: number, seconds = 1, frequency = 110): Float32Array {
  return Float32Array.from(
    { length: seconds * SAMPLE_RATE },
    (_, index) => level * Math.sin((2 * Math.PI * frequency * index) / SAMPLE_RATE),
  );
}

function peak(samples: Float32Array): number {
  return samples.reduce((highest, sample) => Math.max(highest, Math.abs(sample)), 0);
}

describe("limitChannels", () => {
  it.each([1.1, 2, 8])("keeps a mix peaking at %s below the ceiling", (level) => {
    const channels = [sine(level), sine(level, 1, 3_000)];
    limitChannels(channels, SAMPLE_RATE);
    for (const channel of channels) {
      expect(peak(channel)).toBeLessThanOrEqual(LIMITER_CEILING + 1e-6);
      expect(peak(channel)).toBeGreaterThan(LIMITER_CEILING * 0.9);
    }
  });

  it("catches a sudden peak on the first and last sample", () => {
    const channel = new Float32Array(2_000);
    channel[0] = 4;
    channel[1_999] = -4;
    limitChannels([channel], SAMPLE_RATE);
    expect(channel[0]).toBeCloseTo(LIMITER_CEILING, 5);
    expect(channel[1_999]).toBeCloseTo(-LIMITER_CEILING, 5);
  });

  it("leaves quiet audio exactly as it was", () => {
    const channels = [sine(0.9), sine(0.3, 1, 700)];
    const original = channels.map((channel) => channel.slice());
    limitChannels(channels, SAMPLE_RATE);
    expect(channels).toEqual(original);
  });

  it("leaves audio alone again once a loud part has passed", () => {
    const channel = new Float32Array([...sine(4), ...sine(0.5, 4)]);
    const original = channel.slice();
    limitChannels([channel], SAMPLE_RATE);
    const settled = 4 * SAMPLE_RATE;
    expect(channel.slice(settled)).toEqual(original.slice(settled));
  });

  it("turns both channels down together, so the stereo image holds", () => {
    const left = sine(3);
    const right = left.map((sample) => sample / 4);
    limitChannels([left, right], SAMPLE_RATE);
    for (let index = 0; index < left.length; index += 97) {
      expect(right[index]).toBeCloseTo(left[index]! / 4, 5);
    }
  });

  it("handles audio shorter than the lookahead", () => {
    const channel = Float32Array.from([0.1, 0.2, 0.3]);
    limitChannels([channel], SAMPLE_RATE);
    expect(channel).toEqual(Float32Array.from([0.1, 0.2, 0.3]));
    expect(() => limitChannels([new Float32Array(0)], SAMPLE_RATE)).not.toThrow();
  });
});

describe("LookaheadLimiter", () => {
  it("gives playback the same samples as export, only later", () => {
    const source = sine(3);
    const exported = source.slice();
    limitChannels([exported], SAMPLE_RATE);

    const limiter = new LookaheadLimiter(SAMPLE_RATE, 1);
    const played = new Float32Array(source.length);
    for (let start = 0; start < source.length; start += 128) {
      limiter.process(
        [source.subarray(start, start + 128)],
        [played.subarray(start, start + 128)],
      );
    }
    expect(played.slice(limiter.latency)).toEqual(
      exported.slice(0, source.length - limiter.latency),
    );
  });

  it("plays out its delayed audio when the input goes quiet", () => {
    const limiter = new LookaheadLimiter(SAMPLE_RATE, 2);
    const ones = () => new Float32Array(128).fill(0.5);
    limiter.process([ones(), ones()], [new Float32Array(128), new Float32Array(128)]);
    const output = [new Float32Array(256), new Float32Array(256)];
    limiter.process([], output);
    expect(peak(output[1]!)).toBe(0.5);
  });
});

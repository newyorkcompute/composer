import { describe, expect, it } from "vitest";
import { integratedLoudness, peakLevel } from "./loudness";

const SAMPLE_RATE = 48_000;

function tone(seconds: number, peakDbfs: number): Float32Array {
  const peak = 10 ** (peakDbfs / 20);
  return Float32Array.from(
    { length: seconds * SAMPLE_RATE },
    (_, i) => peak * Math.sin((2 * Math.PI * 1000 * i) / SAMPLE_RATE),
  );
}

describe("integratedLoudness", () => {
  // The first test signal of EBU Tech 3341.
  it("reads a stereo 1 kHz tone at -23 dBFS as -23 LUFS", () => {
    const channel = tone(5, -23);
    expect(Math.abs(integratedLoudness([channel, channel])! + 23)).toBeLessThan(0.1);
  });

  it("does not count silence around the sound", () => {
    const channel = new Float32Array(20 * SAMPLE_RATE);
    channel.set(tone(10, -23), 5 * SAMPLE_RATE);
    expect(Math.abs(integratedLoudness([channel, channel])! + 23)).toBeLessThan(0.2);
  });

  it("measures audio shorter than one block", () => {
    expect(integratedLoudness([tone(0.2, 0)])).toBeCloseTo(-3.01, 1);
  });

  it("has no answer for silence", () => {
    expect(integratedLoudness([new Float32Array(SAMPLE_RATE)])).toBeNull();
    expect(integratedLoudness([])).toBeNull();
  });
});

describe("peakLevel", () => {
  it("finds the furthest sample from zero in any channel", () => {
    expect(peakLevel([new Float32Array([0.25, -0.5]), new Float32Array([0.125, 0])])).toBe(0.5);
  });
});

import { describe, expect, it } from "vitest";
import { integratedLoudness } from "@composer/listen/loudness";
import { matchTakeGain } from "./match-take-gain";

const RATE = 48_000;
const tone = (hz: number, amplitude: number, seconds = 1) =>
  Float32Array.from(
    { length: seconds * RATE },
    (_, index) => amplitude * Math.sin((2 * Math.PI * hz * index) / RATE),
  );
const silence = (seconds: number) => new Float32Array(seconds * RATE);
const joined = (...parts: Float32Array[]) => {
  const all = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
};
const db = (gain: number) => 20 * Math.log10(gain);

describe("integratedLoudness", () => {
  it("measures the BS.1770 reference tone", () => {
    // A full-scale 997 Hz sine in one channel is defined as -3.01 LUFS.
    expect(integratedLoudness([tone(997, 1)])).toBeCloseTo(-3.01, 1);
  });

  it("ignores gaps, and reports silence as null", () => {
    const loud = tone(440, 0.5, 3);
    expect(integratedLoudness([joined(loud, silence(2))])).toBeCloseTo(
      integratedLoudness([loud])!,
      0,
    );
    expect(integratedLoudness([silence(1)])).toBeNull();
    expect(integratedLoudness([])).toBeNull();
  });

  it("measures audio shorter than one block", () => {
    expect(integratedLoudness([tone(997, 1, 0.2)])).toBeCloseTo(-3.01, 0);
  });
});

describe("matchTakeGain", () => {
  it("turns a louder take down to the one now playing", () => {
    const gain = matchTakeGain({
      reference: [tone(440, 0.1)],
      referenceGain: 1,
      take: [tone(440, 0.4)],
    });
    expect(db(gain)).toBeCloseTo(-12.04, 1);
  });

  it("matches what is heard, including the current take's own gain", () => {
    const gain = matchTakeGain({
      reference: [tone(440, 0.4)],
      referenceGain: 0.25,
      take: [tone(440, 0.1)],
    });
    expect(gain).toBeCloseTo(1, 2);
  });

  it("does not boost a peaky take into clipping", () => {
    const peaky = tone(440, 0.05);
    peaky[100] = 0.8;
    const gain = matchTakeGain({
      reference: [tone(440, 0.4)],
      referenceGain: 1,
      take: [peaky],
    });
    expect(gain).toBeCloseTo(1 / 0.8, 3);
  });

  it("keeps the current gain when either take is silent", () => {
    const input = { referenceGain: 0.7, reference: [tone(440, 0.4)] };
    expect(matchTakeGain({ ...input, take: [silence(1)] })).toBe(0.7);
  });
});

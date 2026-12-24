import { describe, expect, it } from "vitest";
import { createTrackInsert } from "@composer/song/track-inserts";
import { compressorOutputDb, delayEchoes, reverbTailLevel } from "./effect-shapes";

describe("compressorOutputDb", () => {
  const compressor = { ...createTrackInsert("compressor"), thresholdDb: -20, ratio: 4 };

  it("leaves quiet sound alone and holds back what is over the threshold", () => {
    const hardKnee = { ...compressor, kneeDb: 0 };
    expect(compressorOutputDb(hardKnee, -30)).toBe(-30);
    expect(compressorOutputDb(hardKnee, 0)).toBe(-15);
  });

  it("bends without a jump across the knee", () => {
    const softKnee = { ...compressor, kneeDb: 10 };
    expect(compressorOutputDb(softKnee, -10)).toBeCloseTo(compressorOutputDb(softKnee, -10.001), 2);
    expect(compressorOutputDb(softKnee, -10)).toBeCloseTo(-13.75);
  });
});

describe("delayEchoes", () => {
  it("repeats at the set time, each time quieter by the feedback", () => {
    const delay = { ...createTrackInsert("delay"), timeBeats: 1.5, feedback: 0.5, wet: 1 };
    expect(delayEchoes(delay, 4)).toEqual([
      { beat: 1.5, level: 1 },
      { beat: 3, level: 0.5 },
    ]);
  });

  it("has none without any amount", () => {
    expect(delayEchoes({ ...createTrackInsert("delay"), wet: 0 }, 4)).toEqual([]);
  });
});

describe("reverbTailLevel", () => {
  it("waits for the pre-delay, then fades", () => {
    const reverb = { ...createTrackInsert("reverb"), preDelaySeconds: 0.05, wet: 1 };
    expect(reverbTailLevel(reverb, 0.04)).toBe(0);
    expect(reverbTailLevel(reverb, 0.05)).toBeCloseTo(1);
    expect(reverbTailLevel(reverb, 0.5)).toBeLessThan(reverbTailLevel(reverb, 0.2));
  });
});

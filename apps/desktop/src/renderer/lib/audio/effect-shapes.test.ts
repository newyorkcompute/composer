import { describe, expect, it } from "vitest";
import { createTrackInsert } from "@composer/song/track-inserts";
import {
  compressorOutputDb,
  crushedLevel,
  deessedDb,
  delayEchoes,
  distortedLevel,
  flangerDelaySeconds,
  flangerGainDb,
  gatedDb,
  limitedDb,
  phaserGainDb,
  phaserNotchHz,
  reverbTailLevel,
  saturatedLevel,
  tremoloLevel,
} from "./effect-shapes";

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

describe("the pictures of the driven effects", () => {
  const distortion = createTrackInsert("distortion");
  const saturator = createTrackInsert("saturator");

  it("leave the sound as it is without any amount", () => {
    expect(distortedLevel({ ...distortion, wet: 0 }, 0.3)).toBe(0.3);
    expect(saturatedLevel({ ...saturator, wet: 0 }, -0.3)).toBe(-0.3);
  });

  it("flatten the top of the wave, evenly unless there is warmth", () => {
    expect(distortedLevel(distortion, 0.2) / distortedLevel(distortion, 0.5)).toBeGreaterThan(0.9);
    const even = { ...saturator, warmth: 0 };
    expect(saturatedLevel(even, 0.5)).toBeCloseTo(-saturatedLevel(even, -0.5));
    expect(saturatedLevel(saturator, 0.5)).toBeLessThan(-saturatedLevel(saturator, -0.5));
  });
});

it("draws the flanger's first notch where half a wave fits in its delay", () => {
  const flanger = { ...createTrackInsert("flanger"), feedback: 0 };
  expect(flangerDelaySeconds(flanger, 0)).toBe(0.0005);
  expect(flangerGainDb(flanger, 0.0005, 1000)).toBeLessThan(-50);
  expect(flangerGainDb(flanger, 0.0005, 2000)).toBeCloseTo(3, 1);
});

it("draws the tremolo's sides apart by its spread", () => {
  const tremolo = { ...createTrackInsert("tremolo"), rateHz: 1, depth: 1, spread: 1 };
  expect(tremoloLevel(tremolo, 0.25, "left")).toBeCloseTo(1);
  expect(tremoloLevel(tremolo, 0.25, "right")).toBeCloseTo(0);
});

it("draws the phaser's three notches around the middle one", () => {
  const phaser = { ...createTrackInsert("phaser"), feedback: 0, depth: 1 };
  expect(phaserNotchHz(phaser, -1)).toBe(200);
  expect(phaserNotchHz(phaser, 1)).toBe(3200);
  for (const hz of [214.4, 800, 2985.6]) expect(phaserGainDb(phaser, 800, hz)).toBeLessThan(-45);
  expect(phaserGainDb(phaser, 800, 20)).toBeGreaterThan(2);
});

it("draws the bitcrusher's steps", () => {
  const crusher = { ...createTrackInsert("bitcrusher"), bits: 2 };
  expect(crushedLevel(crusher, 0.6, 0.3)).toBe(0.5);
  expect(crushedLevel({ ...crusher, wet: 0 }, 0.6, 0.3)).toBe(0.6);
});

it("draws the limiter's gain up to its ceiling", () => {
  const limiter = { ...createTrackInsert("limiter"), gainDb: 6, ceilingDb: -3 };
  expect(limitedDb(limiter, -20)).toBe(-14);
  expect(limitedDb(limiter, -4)).toBe(-3);
});

it("draws the gate fading to its floor below the threshold", () => {
  const gate = { ...createTrackInsert("gate"), thresholdDb: -30, releaseSeconds: 0.1, floorDb: -20 };
  const [loud, fading, faded] = gatedDb(gate, [-10, -40, ...Array<number>(9).fill(-40)], 0.1);
  expect(loud).toBeCloseTo(-10);
  expect(fading).toBeLessThan(-50);
  expect(faded).toBeLessThan(fading!);
  expect(gatedDb(gate, Array<number>(20).fill(-40), 0.1).at(-1)).toBeCloseTo(-60, 1);
});

describe("deessedDb", () => {
  const deesser = { ...createTrackInsert("deesser"), frequencyHz: 6000, rangeDb: 12 };

  it("takes away the whole range far above its frequency and nothing far below", () => {
    expect(deessedDb(deesser, 60)).toBeCloseTo(0, 3);
    expect(deessedDb(deesser, 600_000)).toBeCloseTo(-12, 3);
    expect(deessedDb(deesser, 6000 * Math.SQRT1_2)).toBeCloseTo(-6, 5);
  });

  it("is flat with no range", () => {
    expect(deessedDb({ ...deesser, rangeDb: 0 }, 9000)).toBeCloseTo(0, 10);
  });
});

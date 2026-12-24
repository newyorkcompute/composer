import { describe, expect, it } from "vitest";
import { TRACK_INSERT_PARAM_SPECS } from "@composer/song/track-inserts";
import { paramRestPosition, paramToPosition, positionToParam, stepParam } from "./param-scale";

const [threshold, ratio] = TRACK_INSERT_PARAM_SPECS.compressor;
const [lowCut, highCut] = TRACK_INSERT_PARAM_SPECS.filter;
const [lowHz, lowDb] = TRACK_INSERT_PARAM_SPECS.eq;
const allSpecs = Object.values(TRACK_INSERT_PARAM_SPECS).flat();

describe("param scale", () => {
  it("finds every default again from its place on the knob", () => {
    for (const spec of allSpecs) {
      expect(positionToParam(spec, paramToPosition(spec, spec.default))).toBeCloseTo(spec.default);
    }
  });

  it("gives every octave the same room, and evenly spaced settings an even scale", () => {
    expect(paramToPosition(lowHz, 200) - paramToPosition(lowHz, 100)).toBeCloseTo(
      paramToPosition(lowHz, 8000) - paramToPosition(lowHz, 4000),
    );
    expect(paramToPosition(threshold, -30)).toBe(0.5);
  });

  it("moves on every key press, also where the scale is finer than a step", () => {
    for (const spec of allSpecs) {
      expect(stepParam(spec, spec.min, 1)).toBeGreaterThan(spec.min);
      expect(stepParam(spec, spec.max, -1)).toBeLessThan(spec.max);
      expect(stepParam(spec, spec.max, 1)).toBe(spec.max);
    }
    expect(stepParam(ratio, 1, 1)).toBe(1.1);
  });

  it("starts the arc where a setting does nothing", () => {
    expect(paramRestPosition(lowDb)).toBe(0.5);
    expect(paramRestPosition(threshold)).toBe(1);
    expect(paramRestPosition(lowCut)).toBe(0);
    expect(paramRestPosition(highCut)).toBe(1);
  });
});

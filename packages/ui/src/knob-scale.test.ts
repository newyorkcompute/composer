import { describe, expect, it } from "vitest";
import { positionToValue, restPosition, stepValue, valueToPosition } from "./knob-scale";

const threshold = { min: -60, max: 0, step: 1, default: 0 };
const ratio = { min: 1, max: 20, step: 0.1, default: 4 };
const lowCut = { min: 20, max: 20_000, step: 1, default: 20 };
const highCut = { min: 20, max: 20_000, step: 1, default: 20_000 };
const lowHz = { min: 20, max: 20_000, step: 1, default: 100 };
const lowDb = { min: -12, max: 12, step: 0.5, default: 0 };
const attack = { min: 0.001, max: 0.1, step: 0.001, default: 0.01 };
const noteLength = { min: 0.25, max: 2, step: 0.25, default: 0.5 };
const allScales = [attack, noteLength, threshold, ratio, lowCut, highCut, lowHz, lowDb];

describe("knob scale", () => {
  it("finds every default again from its place on the knob", () => {
    for (const scale of allScales) {
      expect(positionToValue(scale, valueToPosition(scale, scale.default))).toBeCloseTo(scale.default);
    }
  });

  it("gives every octave the same room, and evenly spaced settings an even scale", () => {
    expect(valueToPosition(lowHz, 200) - valueToPosition(lowHz, 100)).toBeCloseTo(
      valueToPosition(lowHz, 8000) - valueToPosition(lowHz, 4000),
    );
    expect(valueToPosition(threshold, -30)).toBe(0.5);
  });

  it("moves on every key press, also where the scale is finer than a step", () => {
    for (const scale of allScales) {
      expect(stepValue(scale, scale.min, 1)).toBeGreaterThan(scale.min);
      expect(stepValue(scale, scale.max, -1)).toBeLessThan(scale.max);
      expect(stepValue(scale, scale.max, 1)).toBe(scale.max);
    }
    expect(stepValue(ratio, 1, 1)).toBe(1.1);
  });

  it("starts the arc where a setting does nothing", () => {
    expect(restPosition(lowDb)).toBe(0.5);
    expect(restPosition(threshold)).toBe(1);
    expect(restPosition(lowCut)).toBe(0);
    expect(restPosition(highCut)).toBe(1);
  });
});

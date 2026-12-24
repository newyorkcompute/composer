import { describe, expect, it } from "vitest";
import { bpmMatchesWithinOctave } from "./tempo-octave";

describe("bpmMatchesWithinOctave", () => {
  it("matches project tempo and octave equivalents within tolerance", () => {
    expect(bpmMatchesWithinOctave(120, 120)).toBe(true);
    expect(bpmMatchesWithinOctave(60, 120)).toBe(true);
    expect(bpmMatchesWithinOctave(240, 120)).toBe(true);
  });

  it("rejects tempos outside octave tolerance", () => {
    expect(bpmMatchesWithinOctave(130, 120)).toBe(false);
    expect(bpmMatchesWithinOctave(90, 120)).toBe(false);
  });
});

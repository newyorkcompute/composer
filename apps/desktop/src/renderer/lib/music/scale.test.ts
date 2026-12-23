import { describe, expect, it } from "vitest";
import { isPitchInScale } from "./scale";

describe("isPitchInScale", () => {
  it("detects pitches inside C major and A natural minor", () => {
    expect(isPitchInScale(60, "C", "major")).toBe(true);
    expect(isPitchInScale(61, "C", "major")).toBe(false);
    expect(isPitchInScale(57, "A", "naturalMinor")).toBe(true);
    expect(isPitchInScale(58, "A", "naturalMinor")).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { compactScaleLabel } from "./scale-labels";

describe("compactScaleLabel", () => {
  it("uses chord-style labels for major and natural minor scales", () => {
    expect(compactScaleLabel("C", "major")).toBe("C");
    expect(compactScaleLabel("A", "naturalMinor")).toBe("Am");
    expect(compactScaleLabel("F#", "naturalMinor")).toBe("F#m");
  });

  it("keeps explicit scale names for non-major/minor modes", () => {
    expect(compactScaleLabel("D", "dorian")).toBe("D Dorian");
  });
});

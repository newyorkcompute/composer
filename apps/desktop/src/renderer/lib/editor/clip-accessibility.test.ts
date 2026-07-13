import { describe, expect, it } from "vitest";
import { clipAccessibilitySemantics } from "./clip-accessibility";

const baseOptions = {
  clipName: "Verse",
  trackName: "Vocals",
  selected: false,
  locked: false,
  preview: false,
  hasNestedControls: false,
};

describe("clipAccessibilitySemantics", () => {
  it("uses button semantics for keyboard-selectable clips", () => {
    expect(clipAccessibilitySemantics(baseOptions)).toEqual({
      role: "button",
      tabIndex: 0,
      ariaPressed: false,
      ariaLabel: "Verse on Vocals, not selected",
    });
  });

  it("uses a non-focusable group when sliders are nested", () => {
    expect(
      clipAccessibilitySemantics({
        ...baseOptions,
        selected: true,
        hasNestedControls: true,
      }),
    ).toEqual({
      role: "group",
      tabIndex: undefined,
      ariaPressed: undefined,
      ariaLabel: "Verse on Vocals, selected",
    });
  });

  it("announces selected and read-only clip states", () => {
    expect(
      clipAccessibilitySemantics({
        ...baseOptions,
        selected: true,
        locked: true,
        preview: true,
      }).ariaLabel,
    ).toBe("Verse on Vocals, selected, read only, locked, preview");
  });
});

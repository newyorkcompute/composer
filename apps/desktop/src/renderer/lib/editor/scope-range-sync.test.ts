import { describe, expect, it } from "vitest";
import { cycleRangeToBarRange } from "./cycle-range-edit";
import {
  barRangeFromCycleMirror,
  selectionBarRangesEqual,
} from "./scope-range-sync";

const BEATS_PER_BAR = 4;

describe("cycle → selection mirror", () => {
  it("null cycle does not imply clearing barRange", () => {
    expect(barRangeFromCycleMirror(null, BEATS_PER_BAR)).toBeUndefined();
  });

  it("cycle resize mirrors covering bars into selection", () => {
    const cycle = { startBeat: 9, endBeat: 23 };
    expect(cycleRangeToBarRange(cycle, BEATS_PER_BAR)).toEqual({
      startBar: 2,
      endBar: 6,
    });
    expect(barRangeFromCycleMirror(cycle, BEATS_PER_BAR)).toEqual({
      startBar: 2,
      endBar: 6,
    });
  });

  it("mid-bar cycle maps to covering bar range", () => {
    const midBarCycle = { startBeat: 9, endBeat: 23 };
    expect(barRangeFromCycleMirror(midBarCycle, BEATS_PER_BAR)).toEqual({
      startBar: 2,
      endBar: 6,
    });
  });
});

describe("selection bar range independence", () => {
  it("selectionBarRangesEqual ignores unrelated cycle-derived ranges", () => {
    const selectionBarRange = { startBar: 10, endBar: 20 };
    const cycleDerivedBarRange = { startBar: 2, endBar: 6 };
    expect(selectionBarRangesEqual(selectionBarRange, cycleDerivedBarRange)).toBe(
      false,
    );
  });

  it("selectionBarRangesEqual treats identical ranges as equal", () => {
    const a = { startBar: 8, endBar: 16 };
    expect(selectionBarRangesEqual(a, { startBar: 8, endBar: 16 })).toBe(true);
  });

  it("selectionBarRangesEqual treats null distinctly", () => {
    expect(selectionBarRangesEqual(null, null)).toBe(true);
    expect(selectionBarRangesEqual({ startBar: 1, endBar: 5 }, null)).toBe(false);
    expect(selectionBarRangesEqual(null, { startBar: 1, endBar: 5 })).toBe(false);
  });
});

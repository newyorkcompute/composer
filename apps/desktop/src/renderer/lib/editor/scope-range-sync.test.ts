import { describe, expect, it } from "vitest";
import {
  selectionBarRangesEqual,
} from "./scope-range-sync";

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

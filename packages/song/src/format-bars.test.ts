import { describe, expect, it } from "vitest";
import { formatBars, formatBarsLabel } from "./format-bars";

describe("formatBars", () => {
  it("counts from 1 and names a single bar once", () => {
    expect(formatBars({ startBar: 0, endBar: 1 })).toBe("bar 1");
    expect(formatBars({ startBar: 2, endBar: 4 })).toBe("bars 3–4");
    expect(formatBarsLabel({ startBar: 0, endBar: 1 })).toBe("Bar 1");
    expect(formatBarsLabel({ startBar: 2, endBar: 4 })).toBe("Bars 3–4");
  });
});

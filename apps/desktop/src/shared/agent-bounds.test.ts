import { describe, expect, it } from "vitest";

import {
  barRangeSchema,
  beatSpanSchema,
  finiteBeatSchema,
  isValidBarRange,
  isValidBeatSpan,
} from "@composer/desktop/shared/agent-bounds";

describe("agent-bounds", () => {
  it("rejects inverted bar ranges", () => {
    expect(barRangeSchema.safeParse({ startBar: 8, endBar: 8 }).success).toBe(false);
    expect(barRangeSchema.safeParse({ startBar: 16, endBar: 8 }).success).toBe(false);
    expect(barRangeSchema.safeParse({ startBar: 0, endBar: 4 }).success).toBe(true);
  });

  it("rejects non-finite beats", () => {
    expect(finiteBeatSchema.safeParse(Infinity).success).toBe(false);
    expect(finiteBeatSchema.safeParse(Number.NaN).success).toBe(false);
    expect(beatSpanSchema.safeParse({ startBeat: 4, endBeat: Infinity }).success).toBe(false);
  });

  it("allows zero-width beat spans", () => {
    expect(beatSpanSchema.safeParse({ startBeat: 32, endBeat: 32 }).success).toBe(true);
    expect(isValidBeatSpan(32, 32)).toBe(true);
    expect(isValidBarRange({ startBar: 0, endBar: 4 })).toBe(true);
  });
});

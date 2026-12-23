import { describe, expect, it } from "vitest";
import { createTrackInsert } from "@composer/desktop/shared/track-inserts";
import { eqResponseDb } from "./eq-bands";

const flat = createTrackInsert("eq", "eq");

describe("eqResponseDb", () => {
  it("changes nothing at the default settings", () => {
    for (const hz of [20, 440, 20_000]) expect(eqResponseDb(flat, hz)).toBeCloseTo(0);
  });

  it("matches the sound of the browser's own filters", () => {
    const insert = {
      ...flat,
      ...{ lowHz: 120, lowDb: 8, lowMidHz: 400, lowMidDb: -9, lowMidQ: 3 },
      ...{ highMidHz: 2500, highMidDb: 6, highMidQ: 0.7, highHz: 7000, highDb: -10 },
    };
    // Measured in Chromium at 48 kHz, by playing sines through the four filters.
    const measured = [
      [60, 7.45],
      [120, 3.9],
      [400, -8.6],
      [1000, 1.65],
      [2500, 5.82],
      [7000, -3.61],
      [14_000, -9.55],
    ] as const;
    for (const [hz, db] of measured) expect(eqResponseDb(insert, hz)).toBeCloseTo(db, 1);
  });
});

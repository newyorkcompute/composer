import { describe, expect, it } from "vitest";
import { createTrackInsert } from "@composer/song/track-inserts";
import { filterDeviceResponseDb } from "./filter-cuts";

const open = createTrackInsert("filter");

describe("filterDeviceResponseDb", () => {
  it("leaves the middle alone while both cuts are open", () => {
    expect(filterDeviceResponseDb(open, 1000)).toBeCloseTo(0, 1);
  });

  it("is 3 dB down at a cut, and 12 dB further down an octave past it", () => {
    const closed = { ...open, highCutHz: 1000 };
    expect(filterDeviceResponseDb(closed, 1000)).toBeCloseTo(-3, 1);
    expect(filterDeviceResponseDb(closed, 4000) - filterDeviceResponseDb(closed, 2000)).toBeCloseTo(-12, 0);
  });

  it("lifts the sound at a cut by the resonance, but not at an open one", () => {
    const resonant = { ...open, highCutHz: 1000, resonanceDb: 12 };
    expect(filterDeviceResponseDb(resonant, 1000)).toBeCloseTo(9, 1);
    expect(filterDeviceResponseDb({ ...open, resonanceDb: 12 }, 20)).toBeCloseTo(-3, 1);
  });
});

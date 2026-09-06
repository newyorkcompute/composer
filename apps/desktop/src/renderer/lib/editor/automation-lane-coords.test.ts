import { describe, expect, it } from "vitest";
import {
  beatFromLanePointer,
  laneYFromValue,
  valueFromLaneY,
} from "./automation-lane-coords";

describe("automation lane coords", () => {
  it("maps lane Y to clamped volume and pan values", () => {
    expect(valueFromLaneY(0, 0, 100, "track.volume")).toBe(2);
    expect(valueFromLaneY(100, 0, 100, "track.volume")).toBe(0);
    expect(valueFromLaneY(50, 0, 100, "track.volume")).toBeCloseTo(1, 6);
    expect(valueFromLaneY(0, 0, 100, "track.pan")).toBe(1);
    expect(valueFromLaneY(100, 0, 100, "track.pan")).toBe(-1);
  });

  it("maps values back to lane Y", () => {
    expect(laneYFromValue(0, 100, "track.volume")).toBe(100);
    expect(laneYFromValue(2, 100, "track.volume")).toBe(0);
    expect(laneYFromValue(0, 100, "track.pan")).toBe(50);
  });

  it("does not double-apply scroll when lane rect already includes scroll offset", () => {
    expect(
      beatFromLanePointer({
        clientX: 200,
        laneLeft: -280,
        pixelsPerBeat: 24,
        snapMode: "off",
        beatsPerBar: 4,
        maxBeat: 64,
      }),
    ).toBe(20);
  });
});

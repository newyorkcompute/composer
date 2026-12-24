import { describe, expect, it } from "vitest";
import { insertAutomationTarget } from "@composer/desktop/shared/automation-targets";
import type { TrackAutomationLane } from "@composer/desktop/shared/track-automation";
import { createTrackInsert, type TrackInsert } from "@composer/desktop/shared/track-inserts";
import { buildControlSchedule, insertsAtTheirPeak, windowFrom } from "./insert-automation";
import type { InsertControl } from "./insert-nodes";

const filter = { ...createTrackInsert("filter", "filter"), highCutHz: 1000, resonanceDb: 6 };
const window = { windowStartBeat: 0, windowEndBeat: 8, secondsPerBeat: 0.5, audioStartTime: 0 };

function lane(
  insert: TrackInsert,
  name: string,
  points: [beat: number, value: number][],
): TrackAutomationLane {
  return {
    target: insertAutomationTarget(insert, name)!,
    enabled: true,
    interpolation: "linear",
    points: points.map(([beat, value], index) => ({ id: `ap-${index}`, beat, value })),
  };
}

/** Follows both the cut and the resonance, and bends where the cut passes 400 Hz. */
const control = {
  follows: ["highCutHz", "resonanceDb"],
  value: ({ highCutHz, resonanceDb }) => Math.min(highCutHz, 400) + resonanceDb,
  curve: "linear",
  bends: { highCutHz: 400 },
} as Partial<InsertControl<"filter">> as InsertControl<"filter">;

const knots = (lanes: TrackAutomationLane[], from = window) =>
  buildControlSchedule(control as never, filter, lanes, from)?.points.map(
    ({ timeSeconds, value, method }) => [timeSeconds, Math.round(value * 1000) / 1000, method],
  );

describe("buildControlSchedule", () => {
  it("is null when no curve that is on moves the control", () => {
    expect(knots([])).toBeUndefined();
    expect(knots([lane(filter, "lowCutHz", [[0, 50]])])).toBeUndefined();
    expect(knots([{ ...lane(filter, "highCutHz", [[0, 50]]), enabled: false }])).toBeUndefined();
  });

  it("adds a point where the shape bends between two points", () => {
    // Two octaves in four beats, so 400 Hz comes halfway.
    expect(knots([lane(filter, "highCutHz", [[0, 200], [4, 800]])])).toEqual([
      [1, 406, "linear"],
      [2, 406, "linear"],
      [4, 406, "linear"],
    ]);
  });

  it("holds the device's own setting until a curve starts, then jumps to it", () => {
    expect(knots([lane(filter, "highCutHz", [[4, 100]])])).toEqual([
      [2, 406, "linear"],
      [2, 106, "set"],
      [4, 106, "linear"],
    ]);
  });

  it("follows two curves at once", () => {
    const lanes = [
      lane(filter, "highCutHz", [[0, 100]]),
      lane(filter, "resonanceDb", [[0, 0], [2, 12], [6, 0]]),
    ];
    expect(knots(lanes)).toEqual([
      [1, 112, "linear"],
      [3, 100, "linear"],
      [4, 100, "linear"],
    ]);
  });

  it("starts and ends partway along a curve", () => {
    const lanes = [lane(filter, "resonanceDb", [[0, 0], [16, 16]])];
    const later = windowFrom(window, 1);
    expect(later).toMatchObject({ windowStartBeat: 2, audioStartTime: 1 });
    expect(buildControlSchedule(control as never, filter, lanes, later)).toEqual({
      initial: { timeSeconds: 0, value: 402 },
      points: [{ timeSeconds: 3, value: 408, method: "linear" }],
    });
  });
});

it("finds how far curves push a device, for its tail", () => {
  const reverb = { ...createTrackInsert("reverb", "reverb"), wet: 0 };
  const curve = lane(reverb, "wet", [[0, 0], [4, 0.6]]);
  expect(insertsAtTheirPeak([reverb], [curve])).toEqual([{ ...reverb, wet: 0.6 }]);
  expect(insertsAtTheirPeak([reverb], [{ ...curve, enabled: false }])).toEqual([reverb]);
});

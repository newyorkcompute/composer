import { describe, expect, it } from "vitest";
import {
  AUTOMATION_BEAT_EPSILON,
  AUTOMATION_POINT_ID_PREFIX,
  AUTOMATION_SCHEDULE_PARITY_TOLERANCE,
  MAX_AUTOMATION_POINTS_PER_LANE,
  MAX_AUTOMATION_SCHEDULE_POINTS,
  buildTrackAutomationSchedule,
  clearAutomationLane,
  cloneTrackAutomation,
  createAutomationPointId,
  createDefaultTrackAutomation,
  deleteAutomationPoints,
  evaluateAutomationAtBeat,
  moveAutomationPoint,
  moveAutomationPoints,
  computeBoundedGroupBeatDelta,
  normalizeTrackAutomation,
  setAutomationEnabled,
  trackAutomationEqual,
  trackAutomationLaneSchema,
  trackAutomationPointSchema,
  trackAutomationSchema,
  upsertAutomationPoint,
} from "./track-automation";

const PROJECT_END_BEAT = 192;
const LARGE_PROJECT_END = 1_000_000;

const volumeLane = {
  target: "track.volume" as const,
  enabled: true,
  interpolation: "linear" as const,
  points: [
    { id: "p1", beat: 0, value: 0.5 },
    { id: "p2", beat: 4, value: 1.5 },
  ],
};

describe("track automation evaluation", () => {
  it("returns base value for disabled, empty, or missing lanes", () => {
    expect(
      evaluateAutomationAtBeat({ lane: undefined, baseValue: 0.8, beat: 2 }),
    ).toBe(0.8);
    expect(
      evaluateAutomationAtBeat({
        lane: { ...volumeLane, enabled: false },
        baseValue: 0.8,
        beat: 2,
      }),
    ).toBe(0.8);
    expect(
      evaluateAutomationAtBeat({
        lane: { ...volumeLane, points: [] },
        baseValue: 0.8,
        beat: 2,
      }),
    ).toBe(0.8);
  });

  it("treats enabled empty lanes like disabled lanes at evaluation time", () => {
    const enabledEmpty = setAutomationEnabled({
      automation: createDefaultTrackAutomation(),
      target: "track.volume",
      enabled: true,
    }).automation;
    expect(
      evaluateAutomationAtBeat({
        lane: enabledEmpty[0],
        baseValue: 0.8,
        beat: 2,
      }),
    ).toBe(0.8);
  });

  it("uses base value before the first point and holds after the last", () => {
    const lane = {
      ...volumeLane,
      points: [
        { id: "p1", beat: 4, value: 0.5 },
        { id: "p2", beat: 8, value: 1.5 },
      ],
    };
    expect(
      evaluateAutomationAtBeat({ lane, baseValue: 0.8, beat: 2 }),
    ).toBe(0.8);
    expect(
      evaluateAutomationAtBeat({ lane: volumeLane, baseValue: 0.8, beat: 10 }),
    ).toBe(1.5);
  });

  it("returns exact point values and linear interpolation between points", () => {
    expect(
      evaluateAutomationAtBeat({ lane: volumeLane, baseValue: 0.8, beat: 0 }),
    ).toBe(0.5);
    expect(
      evaluateAutomationAtBeat({ lane: volumeLane, baseValue: 0.8, beat: 2 }),
    ).toBe(1);
  });

  it("never returns NaN and clamps out-of-range values at runtime", () => {
    const lane = {
      ...volumeLane,
      points: [{ id: "p1", beat: 0, value: 99 }],
    };
    expect(
      Number.isFinite(
        evaluateAutomationAtBeat({ lane, baseValue: Number.NaN, beat: 0 }),
      ),
    ).toBe(true);
    expect(
      evaluateAutomationAtBeat({ lane, baseValue: 0.8, beat: 0 }),
    ).toBe(2);
  });
});

describe("buildTrackAutomationSchedule", () => {
  it("returns base-only schedule for disabled lanes", () => {
    const schedule = buildTrackAutomationSchedule({
      lane: { ...volumeLane, enabled: false },
      baseValue: 0.7,
      windowStartBeat: 0,
      windowEndBeat: 8,
      secondsPerBeat: 0.5,
    });
    expect(schedule).toEqual({
      initial: { timeSeconds: 0, value: 0.7 },
      points: [],
    });
  });

  it("includes interior points and an exact end-window knot", () => {
    const schedule = buildTrackAutomationSchedule({
      lane: volumeLane,
      baseValue: 0.8,
      windowStartBeat: 1,
      windowEndBeat: 3,
      secondsPerBeat: 0.25,
    });

    expect(schedule.initial.value).toBeCloseTo(0.75, 6);
    expect(schedule.points.map((point) => point.timeSeconds)).toEqual([0.5]);
    expect(schedule.points[0]?.value).toBeCloseTo(1.25, 6);
    expect(schedule.points[0]?.method).toBe("linear");

    const times = schedule.points.map((point) => point.timeSeconds);
    expect(new Set(times).size).toBe(times.length);
    expect(schedule.points.length).toBeLessThanOrEqual(MAX_AUTOMATION_SCHEDULE_POINTS);
    expect([...schedule.points.map((point) => point.timeSeconds)]).toEqual(
      [...schedule.points.map((point) => point.timeSeconds)].sort((a, b) => a - b),
    );
  });

  it("uses set before the first point and linear between interior points", () => {
    const lane = {
      target: "track.volume" as const,
      enabled: true,
      interpolation: "linear" as const,
      points: [
        { id: "p1", beat: 4, value: 0.5 },
        { id: "p2", beat: 8, value: 1.5 },
      ],
    };
    const schedule = buildTrackAutomationSchedule({
      lane,
      baseValue: 0.8,
      windowStartBeat: 0,
      windowEndBeat: 12,
      secondsPerBeat: 0.5,
    });
    expect(schedule.initial.value).toBe(0.8);
    expect(schedule.points.map((point) => [point.timeSeconds, point.value, point.method])).toEqual([
      [2, 0.5, "set"],
      [4, 1.5, "linear"],
    ]);
  });

  it("starts mid-segment with interpolated initial and linear to the next point", () => {
    const lane = {
      target: "track.volume" as const,
      enabled: true,
      interpolation: "linear" as const,
      points: [
        { id: "p1", beat: 4, value: 0.5 },
        { id: "p2", beat: 8, value: 1.5 },
      ],
    };
    const schedule = buildTrackAutomationSchedule({
      lane,
      baseValue: 0.8,
      windowStartBeat: 6,
      windowEndBeat: 10,
      secondsPerBeat: 1,
    });
    expect(schedule.initial.value).toBeCloseTo(1, 6);
    expect(schedule.points).toEqual([
      { timeSeconds: 2, value: 1.5, method: "linear" },
    ]);
  });

  it("caps schedule output and avoids duplicate times at the boundary", () => {
    const denseLane = {
      target: "track.volume" as const,
      enabled: true,
      interpolation: "linear" as const,
      points: Array.from({ length: MAX_AUTOMATION_POINTS_PER_LANE }, (_, index) => ({
        id: `p-${index}`,
        beat: index,
        value: 1,
      })),
    };
    const schedule = buildTrackAutomationSchedule({
      lane: denseLane,
      baseValue: 0.8,
      windowStartBeat: 0,
      windowEndBeat: MAX_AUTOMATION_POINTS_PER_LANE,
      secondsPerBeat: 1,
    });
    expect(schedule.points.length).toBeLessThanOrEqual(MAX_AUTOMATION_SCHEDULE_POINTS);
    const times = schedule.points.map((point) => point.timeSeconds);
    expect(new Set(times).size).toBe(times.length);
    expect(times).toEqual([...times].sort((left, right) => left - right));
  });

  it("changes knot times with tempo but not beat-domain values", () => {
    const slow = buildTrackAutomationSchedule({
      lane: volumeLane,
      baseValue: 0.8,
      windowStartBeat: 0,
      windowEndBeat: 4,
      secondsPerBeat: 0.5,
    });
    const fast = buildTrackAutomationSchedule({
      lane: volumeLane,
      baseValue: 0.8,
      windowStartBeat: 0,
      windowEndBeat: 4,
      secondsPerBeat: 0.25,
    });

    expect(slow.initial.value).toBe(fast.initial.value);
    expect(slow.points[0]?.value).toBe(fast.points[0]?.value);
    expect(slow.points[0]?.timeSeconds).toBe(fast.points[0]!.timeSeconds * 2);
  });

  it("keeps boundary evaluation within parity tolerance", () => {
    const schedule = buildTrackAutomationSchedule({
      lane: volumeLane,
      baseValue: 0.8,
      windowStartBeat: 2,
      windowEndBeat: 3,
      secondsPerBeat: 1,
    });
    const endValue = evaluateAutomationAtBeat({
      lane: volumeLane,
      baseValue: 0.8,
      beat: 3,
    });
    const lastPoint = schedule.points[schedule.points.length - 1];
    expect(Math.abs((lastPoint?.value ?? 0) - endValue)).toBeLessThanOrEqual(
      AUTOMATION_SCHEDULE_PARITY_TOLERANCE,
    );
  });
});

describe("track automation mutations", () => {
  it("upserts by beat and respects point caps", () => {
    let automation = createDefaultTrackAutomation();
    const first = upsertAutomationPoint({
      automation,
      target: "track.volume",
      point: { beat: 1, value: 0.4 },
      projectEndBeat: LARGE_PROJECT_END,
      createId: () => "uuid-1",
    });
    expect(first.changed).toBe(true);
    automation = first.automation;

    const sameBeat = upsertAutomationPoint({
      automation,
      target: "track.volume",
      point: { beat: 1, value: 0.9 },
      projectEndBeat: LARGE_PROJECT_END,
      createId: () => "uuid-2",
    });
    expect(sameBeat.changed).toBe(true);
    expect(sameBeat.automation[0]?.points).toHaveLength(1);
    expect(sameBeat.automation[0]?.points[0]?.id).toBe("ap-uuid-1");

    const oversized = {
      target: "track.volume" as const,
      enabled: true,
      interpolation: "linear" as const,
      points: Array.from({ length: 512 }, (_, index) => ({
        id: `p-${index}`,
        beat: index,
        value: 1,
      })),
    };
    const capped = upsertAutomationPoint({
      automation: [{ ...oversized }],
      target: "track.volume",
      point: { beat: 600, value: 1 },
      projectEndBeat: LARGE_PROJECT_END,
    });
    expect(capped.changed).toBe(false);
    expect(capped.reason).toBe("point_cap");
  });

  it("clamps upsert beats to project end and rejects invalid beats", () => {
    const within = upsertAutomationPoint({
      automation: createDefaultTrackAutomation(),
      target: "track.volume",
      point: { beat: 999, value: 1 },
      projectEndBeat: PROJECT_END_BEAT,
    });
    expect(within.changed).toBe(true);
    expect(within.automation[0]?.points[0]?.beat).toBe(PROJECT_END_BEAT);

    expect(
      upsertAutomationPoint({
        automation: createDefaultTrackAutomation(),
        target: "track.volume",
        point: { beat: -4, value: 1 },
        projectEndBeat: PROJECT_END_BEAT,
      }).automation[0]?.points[0]?.beat,
    ).toBe(0);

    expect(
      upsertAutomationPoint({
        automation: createDefaultTrackAutomation(),
        target: "track.volume",
        point: { beat: Number.NaN, value: 1 },
        projectEndBeat: PROJECT_END_BEAT,
      }).reason,
    ).toBe("invalid_input");

    expect(
      upsertAutomationPoint({
        automation: createDefaultTrackAutomation(),
        target: "track.volume",
        point: { beat: 1, value: 1 },
        projectEndBeat: Number.POSITIVE_INFINITY,
      }).reason,
    ).toBe("invalid_input");
  });

  it("rejects invalid values and unsupported targets without mutating state", () => {
    const automation = createDefaultTrackAutomation();
    expect(
      upsertAutomationPoint({
        automation,
        target: "track.volume",
        point: { beat: 1, value: Number.NaN },
        projectEndBeat: PROJECT_END_BEAT,
      }),
    ).toEqual({ automation, changed: false, reason: "invalid_input" });

    expect(
      upsertAutomationPoint({
        automation,
        target: "track.insert.eq.lowDb",
        point: { beat: 1, value: 0 },
        projectEndBeat: PROJECT_END_BEAT,
      }),
    ).toEqual({ automation, changed: false, reason: "unsupported_target" });
  });

  it("rejects invalid, empty, oversize, and duplicate point ids", () => {
    const automation = upsertAutomationPoint({
      automation: createDefaultTrackAutomation(),
      target: "track.volume",
      point: { id: "p1", beat: 1, value: 1 },
      projectEndBeat: PROJECT_END_BEAT,
    }).automation;

    expect(
      upsertAutomationPoint({
        automation,
        target: "track.volume",
        point: { id: "   ", beat: 2, value: 1 },
        projectEndBeat: PROJECT_END_BEAT,
      }).reason,
    ).toBe("invalid_input");

    expect(
      upsertAutomationPoint({
        automation,
        target: "track.volume",
        point: { id: "p2", beat: 4, value: 1 },
        projectEndBeat: PROJECT_END_BEAT,
      }).changed,
    ).toBe(true);

    expect(
      upsertAutomationPoint({
        automation: upsertAutomationPoint({
          automation: createDefaultTrackAutomation(),
          target: "track.volume",
          point: { id: "ap-fixed", beat: 1, value: 1 },
          projectEndBeat: PROJECT_END_BEAT,
        }).automation,
        target: "track.volume",
        point: { beat: 2, value: 0.5 },
        projectEndBeat: PROJECT_END_BEAT,
        createId: () => "fixed",
      }).reason,
    ).toBe("duplicate_id");

    const oversizeId = "x".repeat(129);
    expect(
      upsertAutomationPoint({
        automation: createDefaultTrackAutomation(),
        target: "track.volume",
        point: { id: oversizeId, beat: 1, value: 1 },
        projectEndBeat: PROJECT_END_BEAT,
      }).reason,
    ).toBe("invalid_input");
  });

  it("moves points with deterministic collision resolution", () => {
    const automation = normalizeTrackAutomation([
      {
        target: "track.pan",
        enabled: true,
        interpolation: "linear",
        points: [
          { id: "a", beat: 1, value: -0.5 },
          { id: "b", beat: 4, value: 0.5 },
        ],
      },
    ]);

    const moved = moveAutomationPoint({
      automation,
      target: "track.pan",
      pointId: "a",
      beat: 4,
      projectEndBeat: 16,
    });
    expect(moved.changed).toBe(true);
    expect(moved.automation[0]?.points.map((point) => point.id)).toEqual(["a"]);
    expect(moved.automation[0]?.points[0]?.beat).toBe(4);

    const movedValue = moveAutomationPoint({
      automation: moved.automation,
      target: "track.pan",
      pointId: "a",
      beat: 4,
      value: 0.25,
      projectEndBeat: 16,
    });
    expect(movedValue.changed).toBe(true);
    expect(movedValue.automation[0]?.points[0]?.value).toBe(0.25);

    expect(
      moveAutomationPoint({
        automation,
        target: "track.pan",
        pointId: "a",
        beat: 2,
        projectEndBeat: Number.NaN,
      }).reason,
    ).toBe("invalid_input");
  });

  it("computes bounded group beat delta without collapsing spacing at bounds", () => {
    expect(computeBoundedGroupBeatDelta([2, 4, 6], -3, 16)).toBe(-2);
    expect(computeBoundedGroupBeatDelta([14, 15], 2, 16)).toBe(1);
    expect(computeBoundedGroupBeatDelta([2, 4], 0, 16)).toBe(0);
  });

  it("moves multiple automation points in one batch with deterministic collision handling", () => {
    const automation = normalizeTrackAutomation([
      {
        target: "track.volume",
        enabled: true,
        interpolation: "linear",
        points: [
          { id: "p1", beat: 2, value: 0.5 },
          { id: "p2", beat: 4, value: 1 },
          { id: "p3", beat: 8, value: 0.75 },
        ],
      },
    ]);

    const moved = moveAutomationPoints({
      automation,
      target: "track.volume",
      projectEndBeat: 16,
      moves: [
        { pointId: "p1", beat: 3, value: 0.5 },
        { pointId: "p2", beat: 5, value: 1 },
      ],
    });
    expect(moved.changed).toBe(true);
    expect(moved.automation[0]?.points.map((point) => [point.id, point.beat])).toEqual([
      ["p1", 3],
      ["p2", 5],
      ["p3", 8],
    ]);

    const colliding = moveAutomationPoints({
      automation,
      target: "track.volume",
      projectEndBeat: 16,
      moves: [
        { pointId: "p1", beat: 4, value: 0.6 },
        { pointId: "p2", beat: 6, value: 1.1 },
      ],
    });
    expect(colliding.changed).toBe(true);
    expect(colliding.automation[0]?.points.map((point) => point.id)).toEqual(["p1", "p2", "p3"]);
    expect(colliding.automation[0]?.points.find((point) => point.id === "p1")?.beat).toBe(4);
  });

  it("deletes, toggles enabled, and clears lanes", () => {
    const automation = upsertAutomationPoint({
      automation: createDefaultTrackAutomation(),
      target: "track.volume",
      point: { id: "p1", beat: 2, value: 1 },
      projectEndBeat: PROJECT_END_BEAT,
    }).automation;

    const disabled = setAutomationEnabled({
      automation,
      target: "track.volume",
      enabled: false,
    });
    expect(disabled.changed).toBe(true);

    const deleted = deleteAutomationPoints({
      automation,
      target: "track.volume",
      pointIds: ["p1"],
    });
    expect(deleted.changed).toBe(true);
    expect(deleted.automation).toEqual([]);

    const cleared = clearAutomationLane({
      automation: upsertAutomationPoint({
        automation: createDefaultTrackAutomation(),
        target: "track.pan",
        point: { id: "p2", beat: 1, value: 0 },
        projectEndBeat: PROJECT_END_BEAT,
      }).automation,
      target: "track.pan",
    });
    expect(cleared.changed).toBe(true);
    expect(cleared.automation).toEqual([]);
  });

  it("uses injectable ids with prefix bounds and truncation", () => {
    expect(createAutomationPointId(() => "fixed")).toBe(`${AUTOMATION_POINT_ID_PREFIX}fixed`);
    expect(createAutomationPointId(() => "   ")).toBeNull();
    const longCore = "x".repeat(200);
    const truncated = createAutomationPointId(() => longCore);
    expect(truncated?.length).toBeLessThanOrEqual(128);
    expect(truncated?.startsWith(AUTOMATION_POINT_ID_PREFIX)).toBe(true);
  });

  it("deep-clones automation graphs independently", () => {
    const source = upsertAutomationPoint({
      automation: createDefaultTrackAutomation(),
      target: "track.volume",
      point: { id: "p1", beat: 1, value: 1 },
      projectEndBeat: PROJECT_END_BEAT,
    }).automation;
    const clone = cloneTrackAutomation(source);
    expect(trackAutomationEqual(source, clone)).toBe(true);
    expect(clone).not.toBe(source);
    expect(clone[0]?.points).not.toBe(source[0]?.points);
    clone[0]!.points[0]!.value = 0.1;
    expect(source[0]?.points[0]?.value).toBe(1);
  });
});

describe("trackAutomationSchema", () => {
  it("rejects duplicate targets, beats, ids, out-of-order points, and oversize lanes", () => {
    const valid = trackAutomationSchema.safeParse([
      {
        target: "track.volume",
        enabled: true,
        interpolation: "linear",
        points: [{ id: "p1", beat: 0, value: 1 }],
      },
    ]);
    expect(valid.success).toBe(true);

    expect(
      trackAutomationSchema.safeParse([
        { target: "track.volume", enabled: true, interpolation: "linear", points: [] },
        { target: "track.volume", enabled: true, interpolation: "linear", points: [] },
      ]).success,
    ).toBe(false);

    expect(
      trackAutomationSchema.safeParse([
        {
          target: "track.volume",
          enabled: true,
          interpolation: "linear",
          points: [
            { id: "p1", beat: 2, value: 1 },
            { id: "p2", beat: 2 + AUTOMATION_BEAT_EPSILON / 2, value: 0.5 },
          ],
        },
      ]).success,
    ).toBe(false);

    expect(
      trackAutomationSchema.safeParse([
        {
          target: "track.volume",
          enabled: true,
          interpolation: "linear",
          points: [
            { id: "dup", beat: 1, value: 1 },
            { id: "dup", beat: 4, value: 0.5 },
          ],
        },
      ]).success,
    ).toBe(false);

    expect(
      trackAutomationSchema.safeParse([
        {
          target: "track.volume",
          enabled: true,
          interpolation: "linear",
          points: [
            { id: "p2", beat: 4, value: 1 },
            { id: "p1", beat: 1, value: 0.5 },
          ],
        },
      ]).success,
    ).toBe(false);

    expect(
      trackAutomationSchema.safeParse([
        {
          target: "track.insert.eq.lowDb",
          enabled: true,
          interpolation: "linear",
          points: [],
        },
      ]).success,
    ).toBe(false);
  });

  it("rejects extra keys on point and lane objects", () => {
    expect(
      trackAutomationPointSchema.safeParse({
        id: "p1",
        beat: 0,
        value: 1,
        extra: true,
      }).success,
    ).toBe(false);

    expect(
      trackAutomationLaneSchema.safeParse({
        target: "track.volume",
        enabled: true,
        interpolation: "linear",
        points: [],
        extra: true,
      }).success,
    ).toBe(false);
  });
});

describe("a curve on a frequency", () => {
  const lane = {
    target: "insert:filter:highCutHz:filter" as const,
    enabled: true,
    interpolation: "linear" as const,
    points: [
      { id: "ap-1", beat: 0, value: 200 },
      { id: "ap-2", beat: 4, value: 3200 },
    ],
  };

  it("is saved, unless the setting can't change over time", () => {
    expect(trackAutomationSchema.safeParse([lane]).success).toBe(true);
    const fixed = { ...lane, target: "insert:reverb:decaySeconds:reverb" };
    expect(trackAutomationSchema.safeParse([fixed]).success).toBe(false);
  });

  it("passes each octave in the same time", () => {
    const at = (beat: number) => evaluateAutomationAtBeat({ lane, baseValue: 20_000, beat });
    expect([1, 2, 3].map((beat) => Math.round(at(beat)))).toEqual([400, 800, 1600]);
  });

  it("is scheduled as an exponential ramp", () => {
    const { points } = buildTrackAutomationSchedule({
      lane,
      baseValue: 20_000,
      windowStartBeat: 0,
      windowEndBeat: 8,
      secondsPerBeat: 0.5,
    });
    expect(points).toEqual([{ timeSeconds: 2, value: 3200, method: "exponential" }]);
  });
});

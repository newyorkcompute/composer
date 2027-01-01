import { describe, expect, it } from "vitest";
import { insertAutomationTarget } from "@composer/song/automation-targets";
import { TEST_RECIPES } from "@composer/song/recipe-fixtures";
import { createRecipeInsert } from "@composer/song/recipe-knobs";
import type { Recipe, RecipeSignal } from "@composer/song/recipes";
import type { TrackAutomationLane } from "@composer/song/track-automation";
import { createTrackInsert, type RecipeInsert, type TrackInsert } from "@composer/song/track-inserts";
import { buildControlSchedule, insertsAtTheirPeak, turnsBefore, windowFrom } from "./insert-automation";
import { nativeControlRules, type ControlRule } from "./device-controls";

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
} satisfies ControlRule<"filter">;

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

it("moves a knob of a described effect in its own unit, and its octaves evenly", () => {
  const tide = createRecipeInsert(TEST_RECIPES.tide, "tide");
  const automation = [
    {
      target: insertAutomationTarget(tide, "deep")!,
      enabled: true,
      interpolation: "linear" as const,
      points: [[0, 0], [4, 0.2]].map(([beat, value]) => ({ id: `ap-${beat}`, beat: beat!, value: value! })),
    },
  ];
  const [speed, pull, deep] = nativeControlRules(tide).map((rule) =>
    buildControlSchedule(rule, tide, automation, { windowStartBeat: 0, windowEndBeat: 4, secondsPerBeat: 0.5 }),
  );
  expect([speed, pull]).toEqual([null, null]);
  expect(deep).toEqual({
    initial: { timeSeconds: 0, value: 500 },
    points: [{ timeSeconds: 2, value: expect.closeTo(1000), method: "exponential" }],
  });
});

it("finds how far curves push a device, for its tail", () => {
  const reverb = { ...createTrackInsert("reverb", "reverb"), wet: 0 };
  const curve = lane(reverb, "wet", [[0, 0], [4, 0.6]]);
  expect(insertsAtTheirPeak([reverb], [curve], 0.5)).toEqual([{ ...reverb, wet: 0.6 }]);
  expect(insertsAtTheirPeak([reverb], [{ ...curve, enabled: false }], 0.5)).toEqual([reverb]);
});

it("finds the ends of its knobs' curves where an effect rings the longest", () => {
  const percent = (id: string) => ({ id, name: id, min: 0, max: 1, value: id === "damp" ? 1 : 0, unit: "%" as const });
  const echo = (repeats: RecipeSignal, knobs: string[]): RecipeInsert => {
    const recipe: Recipe = {
      name: "Echo",
      knobs: knobs.map(percent),
      blocks: [
        { id: "echo", block: "read", line: "tape", seconds: 0.2 },
        { id: "back", block: "multiply", a: "echo", b: repeats },
        { id: "fed", block: "add", a: "in", b: "back" },
        { id: "kept", block: "write", line: "tape", in: "fed" },
        { id: "out", block: "mix", a: "in", b: "echo", amount: knobs.includes("wet") ? { knob: "wet" } : 0.5 },
      ],
      output: "out",
      level: 1,
    };
    return createRecipeInsert(recipe, "echo");
  };
  const longest = (insert: RecipeInsert) => {
    const curves = insert.recipe.knobs.map(({ id }) => ({
      target: insertAutomationTarget(insert, id)!,
      enabled: true,
      interpolation: "linear" as const,
      points: [0, 1].map((at) => ({ id: `ap-${at}`, beat: at, value: at })),
    }));
    const [found] = insertsAtTheirPeak([insert], curves, 0.5);
    return found?.type === "recipe" ? found.values : undefined;
  };
  // A knob that makes it ring shorter.
  expect(longest(echo({ knob: "damp", from: 0.9, to: 0 }, ["damp"]))).toEqual({ damp: 0 });
  // The repeats are heard only while the other knob is up.
  expect(longest(echo({ knob: "repeats", from: 0, to: 0.9 }, ["repeats", "wet"]))).toEqual({ repeats: 1, wet: 1 });
  expect(longest(echo({ knob: "damp", from: 0.9, to: 0 }, ["damp", "wet"]))).toEqual({ damp: 0, wet: 1 });
});

it("counts how often a device has moved since the song started", () => {
  const tremolo = { ...createTrackInsert("tremolo", "tremolo"), rateHz: 2 };
  const rate = {
    follows: ["rateHz"],
    value: ({ rateHz }: { rateHz: number }) => rateHz,
    curve: "exponential",
  } as never;
  const at = (beat: number, points: [number, number][]) =>
    turnsBefore(rate, tremolo, points.length > 0 ? [lane(tremolo, "rateHz", points)] : [], {
      windowStartBeat: beat,
      windowEndBeat: 100,
      secondsPerBeat: 0.5,
      audioStartTime: 3,
    });
  expect(at(0, [])).toBe(0);
  expect(at(6, [])).toBe(6);
  // Two seconds at its own rate, then two at 4 Hz.
  expect(at(8, [[4, 4]])).toBeCloseTo(12);
  // Speeding up from 1 to 8 Hz over two seconds.
  expect(at(4, [[0, 1], [4, 8]])).toBeCloseTo((2 * 7) / Math.log(8));
});

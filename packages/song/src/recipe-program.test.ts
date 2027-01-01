import { describe, expect, it } from "vitest";

import { TEST_RECIPES } from "./recipe-fixtures";
import { compileRecipe, recipeSchema } from "./recipe-program";
import type { Recipe } from "./recipes";

const ROW_VALUES = 8;

const plain: Recipe = {
  name: "Plain",
  knobs: [{ id: "tone", name: "Tone", min: 100, max: 1000, value: 500, unit: "Hz" }],
  blocks: [{ id: "out", block: "lowpass", in: "in", hz: { knob: "tone" } }],
  output: "out",
  level: 1,
};

function rowsOf(recipe: Recipe): number[][] {
  const [count, , ...values] = compileRecipe(recipe);
  return Array.from({ length: count! }, (_, index) => values.slice(index * ROW_VALUES, (index + 1) * ROW_VALUES));
}

/** What the schema says about a recipe that it refuses. */
const problemOf = (changes: Partial<Record<keyof Recipe, unknown>>) =>
  recipeSchema.safeParse({ ...plain, ...changes }).error?.issues[0]?.message;

describe("compileRecipe", () => {
  it("lists each block after what goes into it", () => {
    expect(rowsOf(plain)).toEqual([
      [0, 0, 0, 0, 0, 0, 0, 0],
      [1, 0, 0, 0, 0, 0, 1, 0],
      [11, 0, 1, 0, 0, 0, 0, 0],
      [2, 0, 0, 0, 1, 0, 0, 0],
      [4, 2, 3, 0, 0, 0, 0, 0],
    ]);
  });

  it("has a knob move an input between two numbers, in a straight line or in octaves", () => {
    const reach = (curve?: "even") =>
      rowsOf({
        ...plain,
        knobs: [{ id: "tone", name: "Tone", min: 1, max: 3, value: 1, unit: "" }],
        blocks: [{ id: "out", block: "lowpass", in: "in", hz: { knob: "tone", from: 256, to: 1024, curve } }],
      })[1]!.slice(4);
    // Starts at 256 for a knob at 1, and gains 384 for each step.
    expect(reach()).toEqual([0, -128, 384, 0]);
    // 2 to the power of 8, then one octave for each step.
    expect(reach("even")).toEqual([0, 7, 1, 1]);
  });

  it("has numbers and knobs in the program only once", () => {
    const filter = (id: string, hz: number) => ({ id, block: "lowpass", in: "in", hz }) as const;
    const count = (...hz: number[]) =>
      rowsOf({ ...plain, blocks: hz.map((value, index) => filter(`f${index}`, value)), output: "f0" }).length;
    expect(count(200, 300) - count(200, 200)).toBe(1);
  });

  it("refuses a block that the engines would refuse", () => {
    const reverb = { id: "out", block: "reverb", in: "in", keep: 0.5, size: 3, bright: 1 } as const;
    expect(() => compileRecipe({ ...plain, blocks: [reverb] })).toThrow("size");
  });
});

describe("recipeSchema", () => {
  it.each(Object.entries(TEST_RECIPES))("takes %s as it is", (_, recipe) => {
    expect(recipeSchema.parse(recipe)).toEqual(recipe);
  });

  it.each([
    ["an unknown block", { blocks: [{ id: "out", block: "explode", in: "in" }] }, /discriminator|Invalid/],
    ["a block that comes later", { blocks: [{ id: "out", block: "swap", in: "next" }, { id: "next", block: "swap", in: "in" }] }, /No earlier block is called “next”/],
    ["a block that feeds itself", { blocks: [{ id: "out", block: "swap", in: "out" }] }, /No earlier block is called “out”/],
    ["two blocks of one name", { blocks: [{ id: "out", block: "swap", in: "in" }, { id: "out", block: "swap", in: "in" }] }, /Two blocks are called “out”/],
    ["an unknown knob", { knobs: [] }, /No knob has the id “tone”/],
    ["an unknown output", { output: "elsewhere" }, /No earlier block is called “elsewhere”/],
    ["an echo of nothing", { blocks: [{ id: "out", block: "read", line: "tape", seconds: 1 }] }, /No block writes to the line “tape”/],
    ["two blocks that write to one line", { blocks: ["a", "out"].map((id) => ({ id, block: "write", line: "tape", in: "in" })) }, /Only one block can write/],
    ["too many reverbs", { blocks: ["a", "b", "c", "out"].map((id) => ({ id, block: "reverb", in: "in", keep: 0.5, size: 1, bright: 1 })) }, /at most 3 blocks of the kind “reverb”/],
    ["octaves from zero", { blocks: [{ id: "out", block: "lowpass", in: "in", hz: { knob: "tone", from: 0, to: 9, curve: "even" } }] }, /has to stay above 0/],
    ["a knob that starts outside its range", { knobs: [{ ...plain.knobs[0], value: 5 }] }, /starts outside its range/],
    ["a knob without a range", { knobs: [{ ...plain.knobs[0], min: 1000 }] }, /needs a max above its min/],
    ["a tiny knob that moves far", { knobs: [{ ...plain.knobs[0], min: 1, max: 1.001, value: 1 }], blocks: [{ id: "out", block: "lowpass", in: "in", hz: { knob: "tone", from: 20, to: 20_000 } }] }, /too small a range/],
    ["choices that leave out where the knob starts", { knobs: [{ ...plain.knobs[0], choices: [100, 200] }] }, /include its value/],
    ["two knobs of one id", { knobs: [plain.knobs[0], plain.knobs[0]] }, /Two knobs have the same id/],
    ["a frequency from zero", { knobs: [{ ...plain.knobs[0], min: 0 }] }, /above 0 Hz/],
    ["a frequency that is almost zero", { knobs: [{ ...plain.knobs[0], min: 5e-324 }] }, /at 0.001 or more/],
    ["a knob that hardly turns", { knobs: [{ ...plain.knobs[0], unit: "", min: 0, max: 5e-324, value: 0 }] }, /too close together/],
    ["more than fits", { blocks: Array.from({ length: 64 }, (_, index) => ({ id: index ? `b${index}` : "out", block: "range", in: index / 7, times: 1, plus: 0, low: 0, high: 1 })) }, /too many blocks/],
  ])("refuses %s", (_, changes, problem) => {
    expect(problemOf(changes)).toMatch(problem);
  });
});

import { TEST_RECIPES } from "@composer/song/recipe-fixtures";
import type { Recipe } from "@composer/song/recipes";
import { expect, it } from "vitest";
import { checkRecipe } from "./recipe-check";

const AT_120 = { secondsPerBeat: 0.5 };

const problemOf = async (changes: Partial<Recipe>) => {
  const check = await checkRecipe({ ...TEST_RECIPES.dirt, ...changes }, AT_120);
  return check.ok ? null : check.problem;
};

it.each(["tape", "dirt", "choir", "tide"] as const)("lets %s pass, about as loud as before", async (name) => {
  const { level: _, ...recipe } = TEST_RECIPES[name];
  const check = await checkRecipe(recipe, AT_120);
  expect(check).toMatchObject({ ok: true });
  // The levels of these were set by ear.
  if (check.ok) expect(Math.abs(Math.log2(check.recipe.level / TEST_RECIPES[name].level))).toBeLessThan(1);
});

it("keeps a level that was given", async () => {
  expect(await checkRecipe({ ...TEST_RECIPES.dirt, level: 0.5 }, AT_120)).toMatchObject({ ok: true, recipe: { level: 0.5 } });
});

it("says why an effect is no good", async () => {
  const blocks = (...some: Recipe["blocks"]) => ({ knobs: [], blocks: some, output: some.at(-1)!.id });
  expect(await problemOf(blocks({ id: "out", block: "multiply", a: "in", b: 0 }))).toMatch(/Nothing comes out/);
  expect(await problemOf({ ...blocks({ id: "out", block: "multiply", a: "in", b: 1 }), level: 1 })).toMatch(/stays as it was/);
  expect(await problemOf(blocks({ id: "out", block: "add", a: "in", b: 0.4 }))).toMatch(/above or below zero/);
  const apart = [{ id: "side", block: "pan", in: 0.4, place: 1 }, { id: "other", block: "pan", in: -0.4, place: -1 }, { id: "both", block: "add", a: "side", b: "other" }, { id: "out", block: "add", a: "in", b: "both" }] as const;
  expect(await problemOf(blocks(...apart))).toMatch(/above or below zero/);
});

it("hears that only the loudness is other, which it evens out", async () => {
  const half: Recipe["blocks"] = [{ id: "out", block: "multiply", a: "in", b: 0.5 }];
  const check = await checkRecipe({ name: "Half", knobs: [], blocks: half, output: "out" }, AT_120);
  expect(check).toMatchObject({ ok: false, problem: expect.stringMatching(/stays as it was/) });
});

it("turns down a knob that does nothing", async () => {
  const dead = { id: "glue", name: "Glue", min: 0, max: 1, value: 0.5, unit: "%" } as const;
  expect(await problemOf({ knobs: [...TEST_RECIPES.dirt.knobs, dead] })).toMatch(/“Glue” changes nothing/);
});

it("follows echoes through several lines in a circle", async () => {
  const circle = (count: number, back: number) => {
    const names = ["one", "two", "three", "four"].slice(0, count);
    const reads = names.map((line) => ({ id: `${line}Echo`, block: "read" as const, line, seconds: 2 }));
    const writes = names.slice(1).map((line, index) => ({ id: line, block: "write" as const, line, in: reads[index]!.id }));
    const last = reads.at(-1)!.id;
    return checkRecipe({
      name: "Circle",
      knobs: [],
      blocks: [
        ...reads,
        ...writes,
        { id: "back", block: "multiply", a: last, b: back },
        { id: "fed", block: "add", a: "in", b: "back" },
        { id: "one", block: "write", line: "one", in: "fed" },
        { id: "out", block: "add", a: "in", b: last },
      ],
      output: "out",
    }, AT_120);
  };
  expect(await circle(3, 0.6)).toMatchObject({ ok: true });
  expect(await circle(4, 1)).toMatchObject({ ok: false, problem: expect.stringMatching(/never fades/) });
});

it("turns down a loop that never ends, also if only a knob makes it so", async () => {
  const bounce = await checkRecipe(TEST_RECIPES.bounce, AT_120);
  expect(bounce).toMatchObject({ ok: false, problem: expect.stringMatching(/never fades away with “.+” all the way up/) });
});

it("lets an effect start without a change only if that is wanted and a knob makes one", async () => {
  const quiet: Recipe = {
    name: "Quiet",
    knobs: [{ id: "cut", name: "Cut", min: 0, max: 1, value: 0, unit: "%" }],
    blocks: [{ id: "out", block: "gain", in: "in", db: { knob: "cut", from: 0, to: -12 } }],
    output: "out",
    level: 1,
  };
  const asked = { ...AT_120, startsUnchanged: true };
  expect(await checkRecipe(quiet, AT_120)).toMatchObject({ ok: false });
  expect(await checkRecipe(quiet, asked)).toMatchObject({ ok: true });
  const dead = { ...quiet, blocks: [{ id: "out", block: "gain" as const, in: "in", db: 0 }] };
  expect(await checkRecipe(dead, asked)).toMatchObject({ ok: false, problem: expect.stringMatching(/wherever its knobs are/) });
});

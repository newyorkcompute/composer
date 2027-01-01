import { TEST_RECIPES } from "@composer/song/recipe-fixtures";
import type { Recipe } from "@composer/song/recipes";
import { expect, it } from "vitest";
import { checkRecipe } from "./recipe-check";

const problemOf = async (changes: Partial<Recipe>) => {
  const check = await checkRecipe({ ...TEST_RECIPES.dirt, ...changes }, 0.5);
  return check.ok ? null : check.problem;
};

it.each(["tape", "dirt", "choir", "tide"] as const)("lets %s pass, about as loud as before", async (name) => {
  const { level: _, ...recipe } = TEST_RECIPES[name];
  const check = await checkRecipe(recipe, 0.5);
  expect(check).toMatchObject({ ok: true });
  // The levels of these were set by ear.
  if (check.ok) expect(Math.abs(Math.log2(check.recipe.level / TEST_RECIPES[name].level))).toBeLessThan(1);
});

it("keeps a level that was given", async () => {
  expect(await checkRecipe({ ...TEST_RECIPES.dirt, level: 0.5 }, 0.5)).toMatchObject({ ok: true, recipe: { level: 0.5 } });
});

it("says why an effect is no good", async () => {
  const blocks = (...some: Recipe["blocks"]) => ({ knobs: [], blocks: some, output: some.at(-1)!.id });
  expect(await problemOf(blocks({ id: "out", block: "multiply", a: "in", b: 0 }))).toMatch(/Nothing comes out/);
  expect(await problemOf({ ...blocks({ id: "out", block: "multiply", a: "in", b: 1 }), level: 1 })).toMatch(/stays as it was/);
  expect(await problemOf(blocks({ id: "out", block: "add", a: "in", b: 0.4 }))).toMatch(/above or below zero/);
});

it("turns down a loop that never ends, also if only a knob makes it so", async () => {
  const bounce = await checkRecipe(TEST_RECIPES.bounce, 0.5);
  expect(bounce).toMatchObject({ ok: false, problem: expect.stringMatching(/never fades away with “.+” all the way up/) });
});

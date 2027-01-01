import { TEST_RECIPES } from "@composer/song/recipe-fixtures";
import { createRecipeInsert } from "@composer/song/recipe-knobs";
import type { Recipe } from "@composer/song/recipes";
import { expect, it } from "vitest";
import { recipeTailSeconds } from "./recipe-tail";

const tailOf = (recipe: Recipe, values = {}) =>
  recipeTailSeconds({ ...createRecipeInsert(recipe), values }, 0.5);

it("finds how long an effect rings on", () => {
  expect(tailOf(TEST_RECIPES.dirt)).toBeLessThan(0.2);
  // An echo every 0.2 seconds, each with 0.6 of the last.
  const echoes = Math.log(0.001 / 0.5) / Math.log(0.6);
  expect(Math.abs(tailOf(TEST_RECIPES.bounce) - 0.2 * echoes)).toBeLessThan(0.5);
});

it("works out the rest of a long tail, and ends one that never would", () => {
  const long = tailOf(TEST_RECIPES.bounce, { repeats: 0.93 });
  const echoes = Math.log(0.001 / 0.5) / Math.log(0.93);
  expect(Math.abs(long / (0.2 * echoes) - 1)).toBeLessThan(0.1);
  expect(tailOf(TEST_RECIPES.bounce, { repeats: 1 })).toBe(60);
});

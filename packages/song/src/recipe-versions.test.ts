import { expect, it } from "vitest";
import { TEST_RECIPES } from "./recipe-fixtures";
import { createRecipeInsert } from "./recipe-knobs";
import { recipeAsTurned, recipeVersions, withNewRecipe, withRecipeVersion } from "./recipe-versions";
import { MAX_OTHER_RECIPE_VERSIONS, trackInsertsSchema, type RecipeInsert } from "./track-inserts";

const { tape, dirt, choir } = TEST_RECIPES;
const first: RecipeInsert = { ...createRecipeInsert(tape, "fx"), values: { wobble: 0.9 } };
const numbers = (insert: RecipeInsert) => recipeVersions(insert).map(({ version }) => version);
const goTo = (insert: RecipeInsert, version: number) => withRecipeVersion([insert], "fx", version)[0] as RecipeInsert;

it("remembers each version with its knobs, and goes back and forth without losing one", () => {
  const third = withNewRecipe(withNewRecipe(first, dirt, {}), choir, { size: 1 });
  expect(third).toMatchObject({ version: 3, recipe: choir });
  const back = goTo(third, 1);
  expect(back).toMatchObject({ version: 1, recipe: tape, values: { wobble: 0.9 } });
  expect(numbers(back)).toEqual([1, 2, 3]);
  expect(goTo(back, 3)).toEqual(third);
  expect(withNewRecipe(back, dirt, {}).version).toBe(4);
  expect(trackInsertsSchema.parse([back])).toEqual([back]);
});

it("stays as it is for a version that it doesn't have", () => {
  expect(goTo(first, 7)).toBe(first);
});

it("forgets the oldest once there are too many", () => {
  let insert = first;
  for (let count = 0; count < 14; count += 1) insert = withNewRecipe(insert, dirt, {});
  expect(insert.otherVersions).toHaveLength(MAX_OTHER_RECIPE_VERSIONS);
  expect(numbers(insert)[0]).toBe(5);
  expect(trackInsertsSchema.safeParse([insert]).success).toBe(true);
});

it("makes a recipe that starts where the knobs are", () => {
  expect(recipeAsTurned(first).knobs.find(({ id }) => id === "wobble")!.value).toBe(0.9);
  expect(recipeAsTurned(createRecipeInsert(tape))).toEqual(tape);
});

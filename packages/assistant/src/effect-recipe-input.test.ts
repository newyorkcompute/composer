import { recipeSchema } from "@composer/song/recipe-program";
import { TEST_RECIPES } from "@composer/song/recipe-fixtures";
import { expect, it } from "vitest";

import { EFFECT_RECIPE_GUIDE, effectRecipeInputSchema } from "./effect-recipe-input";

it("has an example that can be played", () => {
  const example: unknown = JSON.parse(/\{"name":"Night Echo".*\}$/.exec(EFFECT_RECIPE_GUIDE)![0]);
  expect(recipeSchema.parse({ ...effectRecipeInputSchema.parse(example), level: 1 }).name).toBe("Night Echo");
});

it.each(Object.entries(TEST_RECIPES))("keeps every part of %s", (_, recipe) => {
  expect(effectRecipeInputSchema.parse(recipe)).toEqual(recipe);
});

it("knows and explains every kind of block and all that goes into it", () => {
  const kinds = recipeSchema.shape.blocks.unwrap().element.options;
  const known = effectRecipeInputSchema.shape.blocks.element.shape;
  for (const { shape } of kinds) {
    expect(EFFECT_RECIPE_GUIDE).toMatch(new RegExp(`\\b${shape.block.value}\\b`));
    for (const input of Object.keys(shape)) expect(known).toHaveProperty(input);
  }
});

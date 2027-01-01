import { compileRecipe } from "@composer/song/recipe-program";
import type { Recipe } from "@composer/song/recipes";

const programs = new WeakMap<Recipe, { program: Float32Array; key: string }>();

function played(recipe: Recipe) {
  const known = programs.get(recipe);
  if (known) return known;
  const program = compileRecipe(recipe);
  const made = { program, key: program.join() };
  programs.set(recipe, made);
  return made;
}

/** What the engines play. Asked for several times for each version of a song. */
export const recipeProgram = (recipe: Recipe): Float32Array => played(recipe).program;

/** The same for recipes that sound the same. */
export const recipeKey = (recipe: Recipe): string => played(recipe).key;

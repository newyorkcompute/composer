import { recipeKnobValue } from "./recipe-knobs";
import type { Recipe } from "./recipes";
import { MAX_OTHER_RECIPE_VERSIONS, type RecipeInsert, type RecipeVersion, type TrackInserts } from "./track-inserts";

const current = ({ version = 1, recipe, values }: RecipeInsert): RecipeVersion => ({ version, recipe, values });

/** Every version that the effect remembers, oldest first. */
export const recipeVersions = (insert: RecipeInsert): RecipeVersion[] =>
  [...(insert.otherVersions ?? []), current(insert)].sort((one, other) => one.version - other.version);

/** Works differently from now on, and remembers how it was, with its knobs as they were. */
export function withNewRecipe(insert: RecipeInsert, recipe: Recipe, values: RecipeInsert["values"]): RecipeInsert {
  const versions = recipeVersions(insert);
  return {
    ...insert,
    recipe,
    values,
    version: versions.at(-1)!.version + 1,
    otherVersions: versions.slice(-MAX_OTHER_RECIPE_VERSIONS),
  };
}

/** Goes to another version. The one it was stays too, so nothing is lost. */
export const withRecipeVersion = (inserts: TrackInserts, insertId: string, version: number): TrackInserts =>
  inserts.map((insert) => {
    if (insert.id !== insertId || insert.type !== "recipe") return insert;
    const versions = recipeVersions(insert);
    const wanted = versions.find((one) => one.version === version);
    return wanted ? { ...insert, ...wanted, otherVersions: versions.filter((one) => one !== wanted) } : insert;
  });

/** A recipe of its own that starts with the knobs where they are now. */
export const recipeAsTurned = (insert: RecipeInsert): Recipe => ({
  ...insert.recipe,
  knobs: insert.recipe.knobs.map((knob) => ({ ...knob, value: recipeKnobValue(insert, knob) })),
});

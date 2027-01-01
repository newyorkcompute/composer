import type { Recipe, RecipeKnob } from "./recipes";
import { formatTrackInsertParamValue } from "./track-insert-format";
import { newInsertId, type RecipeInsert, type TrackInserts } from "./track-inserts";

/** A new device that plays a recipe, on and with its knobs where the recipe starts them. */
export const createRecipeInsert = (recipe: Recipe, id: string = newInsertId()): RecipeInsert => ({
  id,
  type: "recipe",
  bypass: false,
  recipe,
  values: {},
});

/** The closest that a knob can be to a value. */
function nearestOn({ min, max, choices }: RecipeKnob, value: number): number {
  const inside = Math.min(max, Math.max(min, value));
  return choices
    ? choices.reduce((best, choice) => (Math.abs(choice - inside) < Math.abs(best - inside) ? choice : best))
    : inside;
}

/** Where a knob is now. Its id can be a word that every object knows, such as "constructor". */
export const recipeKnobValue = ({ values }: Pick<RecipeInsert, "values">, knob: RecipeKnob): number =>
  nearestOn(knob, Object.hasOwn(values, knob.id) ? values[knob.id]! : knob.value);

/** Every knob is somewhere else once it is turned, except those that the recipe doesn't have. */
export function withRecipeValues(
  inserts: TrackInserts,
  insertId: string,
  values: RecipeInsert["values"],
): TrackInserts {
  return inserts.map((insert) => {
    if (insert.id !== insertId || insert.type !== "recipe") return insert;
    const turned = insert.recipe.knobs.flatMap((knob) => {
      const value = Object.hasOwn(values, knob.id) ? values[knob.id]! : NaN;
      return Number.isFinite(value) ? [[knob.id, nearestOn(knob, value)]] : [];
    });
    return { ...insert, values: { ...insert.values, ...Object.fromEntries(turned) } };
  });
}

/** Puts every knob back where the recipe starts it. */
export const withRecipeReset = (inserts: TrackInserts, insertId: string): TrackInserts =>
  inserts.map((insert) =>
    insert.id === insertId && insert.type === "recipe" ? { ...insert, values: {} } : insert,
  );

/** Curves can move it, unless it jumps between a few choices. */
export const isRecipeKnobAutomatable = ({ choices }: RecipeKnob): boolean => choices === undefined;

/** Whether every octave gets the same part of the knob's way. */
export const isOctaveKnob = ({ unit }: RecipeKnob): boolean => unit === "Hz";

/** How far along its way a knob is, from 0 to 1. Curves are kept like this, so a new range doesn't break them. */
export function recipeKnobPosition(knob: RecipeKnob, value: number): number {
  const { min, max } = knob;
  return isOctaveKnob(knob) ? Math.log(value / min) / Math.log(max / min) : (value - min) / (max - min);
}

export function recipeKnobAt(knob: RecipeKnob, position: number): number {
  const { min, max } = knob;
  return nearestOn(knob, isOctaveKnob(knob) ? min * (max / min) ** position : min + position * (max - min));
}

export const formatRecipeKnob = (knob: RecipeKnob, value: number): string =>
  formatTrackInsertParamValue(knob, value);

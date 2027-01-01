import { expect, it } from "vitest";
import {
  automationBaseValue,
  automationLabel,
  formatAutomationValue,
  hasAutomationTarget,
  insertAutomationTarget,
  isAutomationTarget,
  listAutomationTargets,
} from "./automation-targets";
import { TEST_RECIPES } from "./recipe-fixtures";
import { createRecipeInsert, recipeKnobAt, recipeKnobPosition, recipeKnobValue, withRecipeReset, withRecipeValues } from "./recipe-knobs";
import type { Recipe } from "./recipes";
import { trackInsertsSchema } from "./track-inserts";

const tide: Recipe = TEST_RECIPES.tide;
const [speed, pull, deep] = tide.knobs;
const insert = createRecipeInsert(tide, "tide");
const channel = { id: "track", volume: 1, pan: 0, inserts: [insert] };
const deepCurve = insertAutomationTarget(insert, "deep")!;

it("keeps a recipe and where its knobs are in the song", () => {
  const turned = withRecipeValues([insert], "tide", { pull: 0.5 });
  expect(trackInsertsSchema.parse(JSON.parse(JSON.stringify(turned)))).toEqual(turned);
  const broken = { ...insert, recipe: { ...tide, output: "nowhere" } };
  expect(trackInsertsSchema.safeParse([broken]).success).toBe(false);
});

it("turns knobs only to where they can be", () => {
  const [turned] = withRecipeValues([insert], "tide", { speed: 5, pull: 3, deep: NaN, other: 1 });
  expect(turned).toEqual({ ...insert, values: { speed: 4, pull: 1 } });
  expect(recipeKnobValue(insert, speed!)).toBe(2);
  expect(withRecipeReset([turned!], "tide")).toEqual([insert]);
});

it("takes a knob with a name that every object knows", () => {
  const odd = { ...speed!, id: "constructor" };
  expect(recipeKnobValue({ values: {} }, odd)).toBe(2);
  const [turned] = withRecipeValues([{ ...insert, recipe: { ...tide, knobs: [odd] } }], "tide", {});
  expect(turned).toMatchObject({ values: {} });
});

it("gives every octave of a frequency the same part of its curve", () => {
  expect(recipeKnobAt(deep!, 0)).toBe(500);
  expect(recipeKnobAt(deep!, 0.2)).toBeCloseTo(1000);
  expect(recipeKnobPosition(deep!, 1000)).toBeCloseTo(0.2);
  expect(recipeKnobPosition(pull!, 0.25)).toBe(0.25);
});

it("offers curves for its knobs, but not for one with choices", () => {
  expect(listAutomationTargets(channel)[1]).toEqual({
    id: "tide",
    label: "Tide",
    targets: [
      { target: "recipe:pull:tide", label: "Pull" },
      { target: "recipe:deep:tide", label: "Underwater" },
    ],
  });
  expect(isAutomationTarget(deepCurve)).toBe(true);
  expect(automationLabel(channel, deepCurve)).toBe("Tide: Underwater");
  expect(formatAutomationValue(channel, deepCurve, 0.2)).toBe("1.0 kHz");
  expect(automationBaseValue(channel, deepCurve)).toBeCloseTo(0.6);
  expect(hasAutomationTarget(channel, deepCurve)).toBe(true);
  expect(hasAutomationTarget({ ...channel, inserts: [] }, deepCurve)).toBe(false);
});

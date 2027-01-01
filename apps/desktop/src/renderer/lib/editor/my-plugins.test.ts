// @vitest-environment jsdom
import { TEST_RECIPES } from "@composer/song/recipe-fixtures";
import { beforeEach, expect, it } from "vitest";
import { forgetPlugin, getMyPlugins, howKept, keepPlugin } from "./my-plugins";

const { tape, dirt } = TEST_RECIPES;
const names = () => getMyPlugins().map(({ name }) => name);

/** As another window of Composer does it. */
function storeElsewhere(plugins: unknown) {
  localStorage.setItem("composer.myPlugins", JSON.stringify(plugins));
  window.dispatchEvent(new StorageEvent("storage", { key: "composer.myPlugins" }));
}

beforeEach(() => storeElsewhere([]));

it("keeps one plugin of each name, in order", () => {
  [tape, dirt, { ...tape, level: 2 }].forEach(keepPlugin);
  expect(names()).toEqual(["Drum Dirt", "Dusty Tape"]);
  expect([tape, { ...tape, level: 2 }, TEST_RECIPES.tide].map((recipe) => howKept(getMyPlugins(), recipe))).toEqual([
    "differently",
    "yes",
    "no",
  ]);
  forgetPlugin("Drum Dirt");
  expect(names()).toEqual(["Dusty Tape"]);
});

it("doesn't lose what another window kept", () => {
  storeElsewhere([dirt]);
  keepPlugin(tape);
  expect(names()).toEqual(["Drum Dirt", "Dusty Tape"]);
  // This window hasn't heard of it yet.
  localStorage.setItem("composer.myPlugins", JSON.stringify([dirt, TEST_RECIPES.tide]));
  forgetPlugin(dirt.name);
  expect(names()).toEqual([TEST_RECIPES.tide.name]);
});

it("leaves out what it can't play", () => {
  storeElsewhere([{ name: "From the future" }, tape]);
  expect(names()).toEqual(["Dusty Tape"]);
  storeElsewhere("nonsense");
  expect(names()).toEqual([]);
});

import { TEST_RECIPES } from "@composer/song/recipe-fixtures";
import { createRecipeInsert } from "@composer/song/recipe-knobs";
import type { Recipe } from "@composer/song/recipes";
import { expect, it } from "vitest";
import { recipeTailSeconds, startMeasuringTails } from "./recipe-tail";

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

it("hears what an effect plays only of the difference between the sides, and echoes that go through several lines", () => {
  const echo = { id: "echo", block: "read", line: "one", seconds: 0.2 } as const;
  const sides: Recipe = {
    name: "Sides",
    knobs: [],
    blocks: [
      { id: "other", block: "swap", in: "in" },
      { id: "turned", block: "multiply", a: "other", b: -1 },
      { id: "apart", block: "add", a: "in", b: "turned" },
      echo,
      { id: "back", block: "multiply", a: "echo", b: 0.6 },
      { id: "fed", block: "add", a: "apart", b: "back" },
      { id: "kept", block: "write", line: "one", in: "fed" },
      { id: "out", block: "add", a: "in", b: "echo" },
    ],
    output: "out",
    level: 1,
  };
  expect(tailOf(sides)).toBeGreaterThan(2);
  const round: Recipe = {
    ...sides,
    blocks: [
      { ...echo, seconds: 2 },
      { id: "second", block: "read", line: "two", seconds: 2 },
      { id: "third", block: "read", line: "three", seconds: 2 },
      { id: "back", block: "multiply", a: "third", b: 0.6 },
      { id: "fed", block: "add", a: "in", b: "back" },
      { id: "w1", block: "write", line: "one", in: "fed" },
      { id: "w2", block: "write", line: "two", in: "echo" },
      { id: "w3", block: "write", line: "three", in: "second" },
      { id: "out", block: "add", a: "in", b: "third" },
    ],
  };
  expect(tailOf(round)).toBeGreaterThan(18);
});

it("stops listening when a song has too many heavy effects, in the same place each time", () => {
  const tails = () => {
    startMeasuringTails();
    return Array.from({ length: 60 }, (_, index) => tailOf(TEST_RECIPES.bounce, { repeats: 0.9 + index / 1000 }));
  };
  const first = tails();
  expect(first[0]).toBeLessThan(60);
  expect(first.at(-1)).toBe(60);
  expect(tails()).toEqual(first);
  startMeasuringTails();
  expect(tailOf(TEST_RECIPES.bounce, { repeats: 0.5 })).toBeLessThan(60);
});

it("counts copies of an effect once, also when each is an object of its own", () => {
  startMeasuringTails();
  const tails = Array.from({ length: 60 }, () => tailOf(structuredClone(TEST_RECIPES.bounce), { repeats: 0.89 }));
  expect(new Set(tails).size).toBe(1);
  expect(tails[0]).toBeLessThan(60);
});

it("waits for echoes that a slow movement lets through again", () => {
  startMeasuringTails();
  const gated: Recipe = {
    name: "Gated",
    knobs: [],
    blocks: [
      { id: "echo", block: "read", line: "one", seconds: 0.2 },
      { id: "back", block: "multiply", a: "echo", b: 0.93 },
      { id: "fed", block: "add", a: "in", b: "back" },
      { id: "kept", block: "write", line: "one", in: "fed" },
      { id: "slow", block: "lfo", rate: 0.1, shape: "square" },
      { id: "gate", block: "range", in: "slow", times: 0.5, plus: 0.5, low: 0, high: 1 },
      { id: "out", block: "multiply", a: "echo", b: "gate" },
    ],
    output: "out",
    level: 1,
  };
  expect(tailOf(gated)).toBeGreaterThan(10);
});

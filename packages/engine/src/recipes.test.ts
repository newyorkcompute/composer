import fs from "node:fs";
import { BLOCK_FRAMES, EffectVoices } from "@composer/effects/effect-voices";
import { TEST_RECIPES } from "@composer/song/recipe-fixtures";
import { compileRecipe } from "@composer/song/recipe-program";
import type { Recipe } from "@composer/song/recipes";
import { expect, it } from "vitest";

import type { EngineRecipeDevice } from "./score";
import { commands, play, renderOffline, renderSong, SAMPLE_RATE, score, setUp, track } from "./test-engine";

const wasm = new WebAssembly.Module(fs.readFileSync(new URL("../../effects/src/effects.wasm", import.meta.url)));
const wave = Float32Array.from({ length: 2 * SAMPLE_RATE }, (_, index) => 0.3 * Math.sin(index / 30));
const audio = setUp(wave);

const deviceOf = (recipe: Recipe, settings = recipe.knobs.map(({ value }) => value)): EngineRecipeDevice => ({
  id: 1,
  type: "recipe",
  program: compileRecipe(recipe),
  settings,
});
const songWith = (...devices: EngineRecipeDevice[]) => score({ tracks: [track({ devices })] });

const largestDifference = (one: Float32Array, other: Float32Array) =>
  one.reduce((most, sample, index) => Math.max(most, Math.abs(sample - other[index]!)), 0);
const loudest = (samples: Float32Array) => largestDifference(samples, new Float32Array(samples.length));

it.each(Object.entries<Recipe>(TEST_RECIPES))("plays %s as the browser's engine does", (_, recipe) => {
  const device = deviceOf(recipe);
  const dry = renderSong(songWith(), { audio, seconds: 0.8 });
  const wet = renderSong(songWith(device), { audio, seconds: 0.8 });
  const voice = new EffectVoices(wasm).startRecipe(device.program, SAMPLE_RATE);
  const length = Math.floor(wet[0].length / BLOCK_FRAMES) * BLOCK_FRAMES;
  const expected = dry.map(() => new Float32Array(length));
  for (let at = 0; at < length; at += BLOCK_FRAMES) {
    const block = (side: Float32Array) => side.subarray(at, at + BLOCK_FRAMES);
    const place = { frame: at, framesPerBeat: SAMPLE_RATE / 2 };
    voice.process(recipe.knobs.map(({ value }) => value), dry.map(block), expected.map(block), place);
  }
  // Until then, the native engine's first beat fades in.
  const settled = 0.1 * SAMPLE_RATE;
  for (const side of [0, 1] as const) {
    const [one, other] = [wet[side].subarray(settled, length), expected[side]!.subarray(settled)];
    expect(largestDifference(one, dry[side].subarray(settled, length))).toBeGreaterThan(0.01);
    expect(largestDifference(one, other)).toBeLessThan(2e-3);
  }
});

it("sounds the same from the middle of the song as from its start", () => {
  const dust: Recipe = { ...TEST_RECIPES.tape, blocks: [{ id: "out", block: "noise" }] };
  const [whole] = renderSong(songWith(deviceOf(dust)), { audio, seconds: 0.9 });
  const [part] = renderSong(songWith(deviceOf(dust)), { audio, fromSeconds: 0.5, seconds: 0.3 });
  const settled = 0.1 * SAMPLE_RATE;
  const same = whole.subarray(0.5 * SAMPLE_RATE + settled);
  expect(loudest(part)).toBeGreaterThan(0.5);
  expect(largestDifference(part.subarray(settled), same)).toBeLessThan(1e-4);
});

it("moves its knobs with their curves", () => {
  const recipe: Recipe = {
    name: "Level",
    knobs: [{ id: "level", name: "Level", min: 0, max: 1, value: 1, unit: "%" }],
    blocks: [{ id: "out", block: "multiply", a: "in", b: { knob: "level" } }],
    output: "out",
    level: 1,
  };
  const points = [
    { atSeconds: 0, value: 0, shape: "set" },
    { atSeconds: 0.5, value: 1, shape: "linear" },
  ] as const;
  const steady = setUp(new Float32Array(SAMPLE_RATE).fill(0.4));
  const [left] = renderSong(songWith({ ...deviceOf(recipe), settings: [{ base: 1, points }] }), { audio: steady });
  // It glides after the curve, so it is about 10 ms behind.
  expect(left[0.25 * SAMPLE_RATE]).toBeCloseTo(0.2, 1);
  expect(left[0.6 * SAMPLE_RATE]).toBeCloseTo(0.4, 3);
});

it("fades to another version of a recipe, whose echoes ring on", () => {
  const echo = (repeats: number): Recipe => ({
    name: "Echo",
    knobs: [],
    blocks: [
      { id: "echo", block: "read", line: "tape", seconds: 0.1 },
      { id: "back", block: "multiply", a: "echo", b: repeats },
      { id: "fed", block: "add", a: "in", b: "back" },
      { id: "kept", block: "write", line: "tape", in: "fed" },
    ],
    output: "echo",
    level: 1,
  });
  const render = (next: Recipe) =>
    renderOffline([
      ...setUp(new Float32Array(0.2 * SAMPLE_RATE).fill(0.2)),
      commands.setScore(songWith(deviceOf(echo(0.9)))),
      play(),
      commands.render(0.5),
      commands.setScore({ ...songWith(deviceOf(next)), revision: 2 }),
      commands.render(0.5),
    ])[0].subarray(0.5 * SAMPLE_RATE);
  const [same, other] = [render(echo(0.9)), render(echo(0.5))];
  expect(loudest(same.subarray(0, 1000))).toBeGreaterThan(0.1);
  expect(loudest(other.subarray(0, 1000))).toBeGreaterThan(0.1);
  expect(loudest(other.subarray(0.4 * SAMPLE_RATE))).toBeLessThan(0.3 * loudest(same.subarray(0.4 * SAMPLE_RATE)));
});

it("stops the engine at a recipe that makes no sense", () => {
  const program = Float32Array.from([1, 5, 0, 0, 0, 0, 0, 0, 0, 0]);
  expect(() => renderSong(songWith({ id: 1, type: "recipe", program, settings: [] }))).toThrow("bad recipe");
});

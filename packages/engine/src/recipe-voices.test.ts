import { readFileSync } from "node:fs";
import { BLOCK_FRAMES, EffectVoices, type RecipeVoice } from "@composer/effects/effect-voices";
import { TEST_RECIPES } from "@composer/song/recipe-fixtures";
import { compileRecipe } from "@composer/song/recipe-program";
import type { Recipe, RecipeBlock } from "@composer/song/recipes";
import { describe, expect, it } from "vitest";

const RATE = 48_000;
const FRAMES_PER_BEAT = RATE / 2;

const module = new WebAssembly.Module(readFileSync(new URL("../../effects/src/effects.wasm", import.meta.url)));

type Sides = [Float32Array, Float32Array];
type Signal = (frame: number) => number;

const sine =
  (hz: number, level = 0.3): Signal =>
  (frame) =>
    level * Math.sin((2 * Math.PI * hz * frame) / RATE);
const silence: Signal = () => 0;
const click: Signal = (frame) => (frame === 0 ? 1 : 0);

const knobsOf = (recipe: Recipe) => recipe.knobs.map(({ value }) => value);

const start = (recipe: Recipe, sampleRate = RATE) =>
  new EffectVoices(module).startRecipe(compileRecipe(recipe), sampleRate);

interface Run {
  from?: number;
  frames?: number;
  knobs?: readonly number[];
  isStill?: boolean;
}

function run(voice: RecipeVoice, signal: Signal, { from = 0, frames = RATE, knobs = [], isStill = false }: Run = {}): Sides {
  const length = Math.ceil(frames / BLOCK_FRAMES) * BLOCK_FRAMES;
  const output: Sides = [new Float32Array(length), new Float32Array(length)];
  for (let at = 0; at < length; at += BLOCK_FRAMES) {
    const block = Float32Array.from({ length: BLOCK_FRAMES }, (_, index) => signal(from + at + index));
    voice.process(
      knobs,
      [block, block],
      output.map((side) => side.subarray(at, at + BLOCK_FRAMES)),
      { frame: isStill ? null : from + at, framesPerBeat: FRAMES_PER_BEAT },
    );
  }
  return output;
}

/** A recipe of a few blocks without knobs. The last one is heard. */
const recipeOf = (...blocks: RecipeBlock[]): Recipe => ({
  name: "Test",
  knobs: [],
  blocks,
  output: blocks.at(-1)!.id,
  level: 1,
});
const render = (blocks: RecipeBlock[], signal: Signal, options?: Run) => run(start(recipeOf(...blocks)), signal, options);

const loudness = (samples: Float32Array) =>
  Math.sqrt(samples.reduce((sum, sample) => sum + sample ** 2, 0) / samples.length);
const loudest = (samples: Float32Array) => samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);
const settled = (samples: Float32Array) => samples.subarray(RATE / 4);
const inDb = (ratio: number) => 20 * Math.log10(ratio);
const gainAt = (blocks: RecipeBlock[], hz: number) =>
  inDb(loudness(settled(render(blocks, sine(hz))[0])) / (0.3 / Math.SQRT2));

function largestDifference(one: Float32Array, other: Float32Array): number {
  return one.reduce((most, sample, index) => Math.max(most, Math.abs(sample - other[index]!)), 0);
}

describe("blocks", () => {
  it("cut what filters leave out, and nothing else", () => {
    const filter = (block: "lowpass" | "highpass" | "bandpass"): RecipeBlock[] => [{ id: "out", block, in: "in", hz: 1000 }];
    expect(gainAt(filter("lowpass"), 100)).toBeCloseTo(0, 0);
    expect(gainAt(filter("lowpass"), 8000)).toBeLessThan(-30);
    expect(gainAt(filter("highpass"), 8000)).toBeCloseTo(0, 0);
    expect(gainAt(filter("highpass"), 100)).toBeLessThan(-30);
    expect(gainAt(filter("bandpass"), 1000)).toBeCloseTo(0, 0);
    expect(gainAt(filter("bandpass"), 100)).toBeLessThan(-15);
  });

  it("play an echo after as many seconds or beats as they are told", () => {
    const echo = (...time: RecipeBlock[]): RecipeBlock[] => [
      ...time,
      { id: "kept", block: "write", line: "tape", in: "in" },
      { id: "out", block: "read", line: "tape", seconds: time.length > 0 ? "time" : 0.1 },
    ];
    expect(render(echo(), click)[0].indexOf(1)).toBe(0.1 * RATE);
    expect(render(echo({ id: "time", block: "beats", in: 0.5 }), click)[0].indexOf(1)).toBe(FRAMES_PER_BEAT / 2);
  });

  it("change the level, the width and the place between the sides", () => {
    expect(gainAt([{ id: "out", block: "gain", in: "in", db: -6 }], 440)).toBeCloseTo(-6, 1);
    const [left, right] = render([{ id: "out", block: "pan", in: "in", place: 1 }], sine(440));
    expect(loudest(left)).toBe(0);
    expect(loudest(right)).toBeCloseTo(0.3, 2);
    const [same, other] = render(
      [
        { id: "left", block: "pan", in: "in", place: -1 },
        { id: "out", block: "width", in: "left", amount: 0 },
      ],
      sine(440),
    );
    expect(loudest(same)).toBeCloseTo(0.15, 2);
    expect(same).toEqual(other);
  });

  it("shift the pitch", () => {
    const crossings = (samples: Float32Array) =>
      samples.reduce((count, sample, index) => count + (index > 0 && sample >= 0 && samples[index - 1]! < 0 ? 1 : 0), 0);
    const [left] = render([{ id: "out", block: "pitch", in: "in", times: 2 }], sine(220), { frames: 2 * RATE });
    expect(crossings(left.subarray(RATE)) / 440).toBeCloseTo(1, 1);
  });

  it("follow how loud a sound is", () => {
    const [left] = render([{ id: "out", block: "follow", in: "in", attack: 0.001, release: 0.5 }], sine(440));
    expect(left[RATE - 1]).toBeCloseTo(0.3, 1);
  });

  it("do not fold the overtones of a hard drive back into the sound", () => {
    // The 9th overtone of 5 kHz is at 45 kHz, which would come back at 3 kHz.
    const [left] = render([{ id: "out", block: "saturate", in: "in", drive: 40 }], sine(5000));
    const at3000 = [Math.sin, Math.cos].map((wave) =>
      settled(left).reduce((sum, sample, index) => sum + sample * wave((2 * Math.PI * 3000 * index) / RATE), 0),
    );
    expect(inDb((2 * Math.hypot(...at3000)) / settled(left).length / 0.3)).toBeLessThan(-50);
  });

  it("let a reverb ring for longer, the more it keeps", () => {
    const tail = (keep: number) =>
      loudness(render([{ id: "out", block: "reverb", in: "in", keep, size: 1, bright: 1 }], click)[0].subarray(RATE / 2));
    expect(tail(0.95)).toBeGreaterThan(20 * tail(0.6));
  });
});

describe.each(Object.entries<Recipe>(TEST_RECIPES))("%s", (_, recipe) => {
  const knobs = knobsOf(recipe);

  it("changes the sound and stays about as loud", () => {
    const dry = loudness(Float32Array.from({ length: 2 * RATE }, (_, frame) => sine(330)(frame)));
    const [left, right] = run(start(recipe), sine(330), { knobs, frames: 2 * RATE });
    const wet = Math.max(loudness(left), loudness(right));
    expect(Math.abs(inDb(wet / dry))).toBeLessThan(6);
    expect(largestDifference(left, Float32Array.from(left, (_sample, frame) => sine(330)(frame)))).toBeGreaterThan(0.05);
  });

  it("plays at other sample rates", () => {
    for (const rate of [44_100, 96_000, 192_000]) {
      expect(loudest(run(start(recipe, rate), sine(330), { knobs })[0])).toBeGreaterThan(0.1);
    }
  });
});

describe("the place in the song", () => {
  const moving = (shape: "sine" | "drift"): RecipeBlock[] => [
    { id: "slow", block: "lfo", rate: 1.7, shape },
    { id: "out", block: "multiply", a: "slow", b: 0.5 },
  ];

  it.each([
    ["movement", moving("sine")],
    ["drift", moving("drift")],
    ["movement on the beat", [{ id: "out", block: "lfo", rate: 2, shape: "triangle", per: "beat" }]],
    ["noise", [{ id: "out", block: "noise" }]],
  ] satisfies [string, RecipeBlock[]][])("decides the %s, wherever playback starts", (_, blocks) => {
    const from = 2 * RATE;
    const [whole] = render(blocks, silence, { frames: 3 * RATE });
    const [part] = render(blocks, silence, { from, frames: RATE });
    expect(loudest(part)).toBeGreaterThan(0.1);
    expect(largestDifference(part, whole.subarray(from, from + part.length))).toBeLessThan(1e-4);
  });

  it("moves without a click when the song jumps", () => {
    const voice = start(recipeOf(...moving("sine")));
    const [before] = run(voice, silence, { frames: RATE / 4 });
    const [after] = run(voice, silence, { from: 10.4 * RATE, frames: RATE / 4 });
    expect(Math.abs(after[0]! - before.at(-1)!)).toBeLessThan(0.01);
    const steps = after.map((sample, index) => (index > 0 ? sample - after[index - 1]! : 0));
    expect(loudest(steps)).toBeLessThan(0.01);
  });

  it("keeps noise quiet while the song stands still, and fades it in and out", () => {
    const voice = start(recipeOf({ id: "out", block: "noise" }));
    expect(loudest(run(voice, silence, { isStill: true })[0])).toBe(0);
    expect(Math.abs(run(voice, silence)[0][0]!)).toBeLessThan(0.01);
    const [still] = run(voice, silence, { isStill: true });
    expect(loudest(still.subarray(0, 100))).toBeGreaterThan(0.3);
    expect(loudest(still.subarray(RATE / 4))).toBe(0);
  });
});

describe("changes", () => {
  it("glide with a knob", () => {
    const recipe: Recipe = {
      ...recipeOf({ id: "out", block: "multiply", a: { knob: "amount" }, b: 1 }),
      knobs: [{ id: "amount", name: "Amount", min: 0, max: 1, value: 0, unit: "%" }],
    };
    const voice = start(recipe);
    run(voice, silence, { knobs: [0], frames: BLOCK_FRAMES });
    const [left] = run(voice, silence, { from: BLOCK_FRAMES, knobs: [1], frames: RATE / 4 });
    expect(left[0]).toBeLessThan(0.01);
    expect(left.at(-1)).toBe(1);
  });

  it("keep the echoes of the version before", () => {
    const echo = (repeats: number): RecipeBlock[] => [
      { id: "echo", block: "read", line: "tape", seconds: 0.25 },
      { id: "back", block: "multiply", a: "echo", b: repeats },
      { id: "fed", block: "add", a: "in", b: "back" },
      { id: "kept", block: "write", line: "tape", in: "fed" },
      { id: "out", block: "gain", in: "echo", db: 0 },
    ];
    const voices = new EffectVoices(module);
    const program = (repeats: number) => compileRecipe(recipeOf(...echo(repeats)));
    const before = voices.startRecipe(program(0.5), RATE);
    run(before, click, { frames: 80 * BLOCK_FRAMES });
    for (const repeats of [0.5, 0.25]) {
      const after = voices.startRecipe(program(repeats), RATE);
      after.carry(before);
      const [left] = run(after, silence, { from: 80 * BLOCK_FRAMES, frames: RATE });
      expect(left[0.25 * RATE - 80 * BLOCK_FRAMES]).toBeCloseTo(1, 3);
      expect(left[0.5 * RATE - 80 * BLOCK_FRAMES]).toBeCloseTo(repeats, 3);
    }
  });

  it("go on from exactly the same sound in the same recipe", () => {
    const recipe = TEST_RECIPES.tape;
    const voices = new EffectVoices(module);
    const [one, other] = [0, 1].map(() => voices.startRecipe(compileRecipe(recipe), RATE)) as [RecipeVoice, RecipeVoice];
    const knobs = knobsOf(recipe);
    run(one, sine(330), { knobs });
    other.carry(one);
    const next = { from: 375 * BLOCK_FRAMES, knobs };
    expect(run(other, sine(330), next)).toEqual(run(one, sine(330), next));
  });
});

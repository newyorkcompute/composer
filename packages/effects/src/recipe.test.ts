import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { BLOCK_FRAMES, EffectVoices, type RecipeVoice } from "./effect-voices";

// What each block does is tested in packages/engine, where tests can use recipes of the song package.

const RATE = 48_000;
const CEILING = 2;

const module = new WebAssembly.Module(readFileSync(path.join(import.meta.dirname, "effects.wasm")));

/** Random numbers from 0 to 1, the same every time. */
function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48_271) % 2_147_483_647;
    return state / 2_147_483_647;
  };
}

/** A program of random blocks, which no one would write. */
function randomProgram(random: () => number): Float32Array {
  const count = 2 + Math.floor(random() * 126);
  const between = (low: number, high: number) => low + random() * (high - low);
  const rows = Array.from({ length: count }, (_, index) => {
    if (index === 0) return [0, 0, 0, 0, 0, 0, 0, 0];
    const block = 1 + Math.floor(random() * 24);
    const recent = () => Math.max(0, index - 1 - Math.floor(random() * (random() < 0.5 ? 4 : index)));
    const wide = random() < 0.25 ? 1000 : 1;
    const fixed = Array.from({ length: 4 }, () => between(-wide, wide));
    // The numbers that only make sense within a range.
    if ([1, 18, 19].includes(block)) fixed[0] = Math.floor(random() * (block === 1 ? 8 : 4));
    if (block === 9) fixed.splice(0, 2, Math.floor(random() * 5), random());
    if ([11, 12, 13, 14].includes(block)) fixed[0] = random();
    if (block === 17) fixed.splice(0, 2, between(0.0001, 5), between(0.0001, 5));
    if (block === 20) fixed.splice(0, 2, between(0.1, 2), random());
    if (block === 21) fixed[0] = between(0.25, 4);
    return [block, recent(), recent(), recent(), ...fixed];
  });
  return Float32Array.from([count, count - 1, ...rows.flat()]);
}

it("never gets louder than the ceiling, and never breaks", () => {
  const random = randomFrom(7);
  const voices = new EffectVoices(module);
  let played = 0;
  for (let attempt = 0; attempt < 300; attempt += 1) {
    let voice: RecipeVoice;
    try {
      voice = voices.startRecipe(randomProgram(random), RATE);
    } catch {
      continue;
    }
    played += 1;
    for (let part = 0; part < 6; part += 1) {
      const level = [0, 1, 20][part % 3]!;
      const from = Math.floor(random() * 1e7);
      const knobs = Array.from({ length: 8 }, () => 2 * random() - 1);
      for (let block = 0; block < 10; block += 1) {
        const sides = [0, 1].map(() => new Float32Array(BLOCK_FRAMES));
        const noise = () => Float32Array.from({ length: BLOCK_FRAMES }, () => level * (2 * random() - 1));
        const place = { frame: from + block * BLOCK_FRAMES, framesPerBeat: 24_000 };
        voice.process(knobs, [noise(), noise()], sides, place);
        // A sample that is no number fails this too.
        for (const side of sides) expect(side.every((sample) => Math.abs(sample) <= CEILING)).toBe(true);
      }
    }
    voice.release();
  }
  expect(played).toBeGreaterThan(50);
});

it("is refused if it is broken", () => {
  // The input, 1,000 Hz, a low-pass filter on the input at that frequency.
  const good = [3, 2, ...[0, 0, 0, 0, 0, 0, 0, 0], ...[2, 0, 0, 0, 1000, 0, 0, 0], ...[11, 0, 1, 0, 0, 0, 0, 0]];
  const withValue = (index: number, value: number) => Float32Array.from(good.with(index, value));
  const refuse = (program: Float32Array) => () => new EffectVoices(module).startRecipe(program, RATE);
  expect(refuse(Float32Array.from(good))).not.toThrow();
  expect(refuse(withValue(0, good[0]! + 1))).toThrow("can't be played");
  expect(refuse(withValue(1, good[0]!))).toThrow("can't be played");
  // The first block after the input: one that doesn't exist, one that feeds itself, and no number.
  expect(refuse(withValue(10, 99))).toThrow("can't be played");
  expect(refuse(withValue(11, 1))).toThrow("can't be played");
  expect(refuse(withValue(14, NaN))).toThrow("can't be played");
  expect(refuse(new Float32Array(5000))).toThrow("too long");
});

type Row = [block: number, from: number[], fixed?: number[]];

/** A program of these rows after the input, of which the last one is heard. */
function programOf(...rows: Row[]): Float32Array {
  const filled = (values: number[], length: number) => Array.from({ length }, (_, index) => values[index] ?? 0);
  return Float32Array.from([
    rows.length + 1,
    rows.length,
    ...filled([], 8),
    ...rows.flatMap(([block, from, fixed = []]) => [block, ...filled(from, 3), ...filled(fixed, 4)]),
  ]);
}

const KNOB = 1;
const NUMBER = 2;
const ADD = 3;
const MULTIPLY = 4;
const LFO = 9;
const LOWPASS = 11;
const READ = 18;
const WRITE = 19;
const REVERB = 20;

/** The left side of one block in which every input sample is `level`. */
function play(voice: RecipeVoice, block: number, level: number, knob = 0): Float32Array {
  const sides = [0, 1].map(() => new Float32Array(BLOCK_FRAMES));
  const input = new Float32Array(BLOCK_FRAMES).fill(level);
  voice.process([knob], [input, input], sides, { frame: block * BLOCK_FRAMES, framesPerBeat: 24_000 });
  return sides[0]!;
}

const loudest = (samples: Float32Array) => samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);

it.each([NaN, Infinity, 0, -48_000, 1e9])("refuses a sample rate of %s", (rate) => {
  expect(() => new EffectVoices(module).startRecipe(programOf([NUMBER, [], [1]]), rate)).toThrow("can't be played");
});

it("lets the sound through while a number is too large, and still has its echoes after that", () => {
  const voice = new EffectVoices(module).startRecipe(
    programOf(
      [KNOB, [], [0, 0, 1e6]],
      [MULTIPLY, [1, 1]],
      [NUMBER, [], [0.1]],
      [READ, [3], [0]],
      [WRITE, [0], [0]],
      [MULTIPLY, [0, 2]],
      [ADD, [4, 6]],
    ),
    RATE,
  );
  play(voice, 0, 1);
  for (let block = 1; block < 20; block += 1) {
    const heard = play(voice, block, 0.25, 1);
    if (block > 1) expect(loudest(heard)).toBe(0.25);
  }
  const after = Array.from({ length: 20 }, (_, index) => loudest(play(voice, 20 + index, 0)));
  expect(Math.max(...after)).toBeGreaterThan(0.9);
});

it("has a knob go as far as a recipe allows", () => {
  const voice = new EffectVoices(module).startRecipe(programOf([KNOB, [], [0, 0, 1e-6]]), RATE);
  expect(play(voice, 0, 0, 1e6)[0]).toBeCloseTo(1);
  expect(play(new EffectVoices(module).startRecipe(programOf([KNOB, [], [0, 0, 1]]), RATE), 0, 0, NaN)[0]).toBe(0);
});

it("has a filter below its lowest frequency stay at that frequency", () => {
  const settled = (hz: number) => {
    const voice = new EffectVoices(module).startRecipe(programOf([NUMBER, [], [hz]], [LOWPASS, [0, 1]]), RATE);
    return Array.from({ length: 200 }, (_, block) => play(voice, block, 1)).at(-1);
  };
  expect(settled(-1)).toEqual(settled(10));
  expect(loudest(settled(-1)!)).toBeGreaterThan(0.5);
});

it.each([[0.9, 1], [1, 0.9], [0.9, 0.91]])("keeps a reverb ringing when its size goes from %s to %s", (from, to) => {
  const voices = new EffectVoices(module);
  const reverb = (size: number) =>
    voices.startRecipe(programOf([NUMBER, [], [0.9]], [REVERB, [0, 1], [size, 1]]), RATE);
  const ringing = reverb(from);
  for (let block = 0; block < 40; block += 1) play(ringing, block, block === 0 ? 1 : 0);
  const changed = reverb(to);
  changed.carry(ringing);
  const after = Array.from({ length: 40 }, (_, index) => loudest(play(changed, 40 + index, 0)));
  expect(Math.max(...after)).toBeGreaterThan(0.05);
});

it("moves at a steady rate in the same way wherever playback starts", () => {
  const start = () => new EffectVoices(module).startRecipe(programOf([NUMBER, [], [2]], [LFO, [1]]), RATE);
  const whole = start();
  const played = Array.from({ length: 100 }, (_, block) => play(whole, block, 0)).at(-1)!;
  play(start(), 99, 0).forEach((sample, index) => expect(sample).toBeCloseTo(played[index]!, 5));
});

it("needs little more memory for many versions than for the largest one", () => {
  const voices = new EffectVoices(module);
  const sizes = Array.from({ length: 56 }, (_, index) => 1 + index);
  for (const blocks of sizes) {
    const rows = Array.from({ length: blocks }, (_, index): Row => (index % 3 ? [ADD, [0]] : [NUMBER, [], [1]]));
    const lines = Array.from({ length: 1 + (blocks % 4) }, (_, line): Row => [WRITE, [0], [line]]);
    const reverbs = Array.from({ length: blocks % 3 }, (): Row => [REVERB, [0, 0], [0.1 + blocks / 30, 1]]);
    voices.startRecipe(programOf(...rows, ...lines, ...reverbs), RATE).release();
  }
  expect(voices["effects"].memory.buffer.byteLength).toBeLessThan(40 * 2 ** 20);
});

it("still has room for a small effect after a large one didn't fit", () => {
  const voices = new EffectVoices(module);
  const grow = vi.spyOn(WebAssembly.Memory.prototype, "grow").mockImplementation(() => {
    throw new RangeError("No more memory");
  });
  const echo = Float32Array.from([2, 1, ...[0, 0, 0, 0, 0, 0, 0, 0], ...[19, 0, 0, 0, 0, 0, 0, 0]]);
  expect(() => voices.startRecipe(echo, RATE)).toThrow("No more memory");
  grow.mockRestore();
  const { memory } = voices["effects"];
  const before = memory.buffer.byteLength;
  voices.start("utility", RATE);
  // The echo alone takes more than a megabyte.
  expect(memory.buffer.byteLength - before).toBeLessThan(1e6);
});

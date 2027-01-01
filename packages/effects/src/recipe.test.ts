import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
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

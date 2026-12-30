/**
 * Checks that the effects sound the same on this machine's own processor as in the app: it runs
 * ten seconds of noise through both and counts the samples that differ. It needs a C++ compiler.
 * Run it with `npx nx run effects:compare-native`.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { BLOCK_FRAMES, EFFECT_TYPES, EffectVoices, MAX_EFFECT_SETTINGS } from "../src/effect-voices.ts";
import { compile, sourceDirectory } from "./compiler.mjs";

const SAMPLE_RATE = 48_000;
const BLOCKS = 3750;
/** The ducker listens to a second sound. */
const INPUT_SIDES = 4;
const OUTPUT_SAMPLES = BLOCKS * 2 * BLOCK_FRAMES;

const SETTINGS = {
  distortion: [24, 5000, 0.8],
  saturator: [18, 0.6, 0.7],
  chorus: [1.3, 0.8, 0.5],
  flanger: [0.4, 0.9, 0.8, 0.5],
  tremolo: [5.5, 0.7, 0.4],
  phaser: [0.7, 0.9, 0.7, 0.5],
  bitcrusher: [5, 7000, 0.8],
  limiter: [12, -3, 0.1],
  gate: [-2.6, 0.05, -40],
  utility: [4, 1.6, 0, 1, 0],
  deesser: [6000, -20, 12],
  ducker: [-12, 4, 0.005, 0.1, 6],
};

const settings = EFFECT_TYPES.map((type) =>
  Float32Array.from({ length: MAX_EFFECT_SETTINGS }, (_, index) => SETTINGS[type][index] ?? 0),
);
const input = Float32Array.from(
  { length: BLOCKS * INPUT_SIDES * BLOCK_FRAMES },
  () => (Math.random() - 0.5) * 1.5,
);

function renderNative() {
  const directory = mkdtempSync(path.join(os.tmpdir(), "composer-effects-"));
  try {
    const program = path.join(directory, "render");
    const inputFile = path.join(directory, "input");
    compile([
      path.join(sourceDirectory, "effects.cpp"),
      path.join(import.meta.dirname, "native-render.cpp"),
      "-o",
      program,
    ]);
    writeFileSync(inputFile, Buffer.concat([...settings, input].map(({ buffer }) => Buffer.from(buffer))));
    const samples = execFileSync(
      program,
      [inputFile, BLOCK_FRAMES, BLOCKS, EFFECT_TYPES.length, SAMPLE_RATE].map(String),
      { maxBuffer: 2 ** 30 },
    );
    return new Float32Array(Uint8Array.from(samples).buffer);
  } finally {
    rmSync(directory, { recursive: true });
  }
}

const native = renderNative();
const module = new WebAssembly.Module(readFileSync(path.join(sourceDirectory, "effects.wasm")));

for (const [index, type] of EFFECT_TYPES.entries()) {
  const voice = new EffectVoices(module).start(type, SAMPLE_RATE);
  voice.moveTo(0.3);
  const sideOf = (samples, block, side, sides) => {
    const from = (block * sides + side) * BLOCK_FRAMES;
    return samples.subarray(from, from + BLOCK_FRAMES);
  };
  const expected = native.subarray(index * OUTPUT_SAMPLES, (index + 1) * OUTPUT_SAMPLES);
  const output = [new Float32Array(BLOCK_FRAMES), new Float32Array(BLOCK_FRAMES)];
  let different = 0;
  for (let block = 0; block < BLOCKS; block += 1) {
    voice.process(settings[index], [0, 1, 2, 3].map((side) => sideOf(input, block, side, INPUT_SIDES)), output);
    for (const [side, samples] of output.entries()) {
      const other = sideOf(expected, block, side, 2);
      samples.forEach((sample, at) => {
        if (sample !== other[at]) different += 1;
      });
    }
  }
  console.log(`${type}: ${different} of ${OUTPUT_SAMPLES} samples differ`);
  if (different > 0) process.exitCode = 1;
}

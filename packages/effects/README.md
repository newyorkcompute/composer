# @composer/effects

The sound of Composer's own distortion, saturator, bitcrusher, chorus,
flanger, phaser, tremolo, limiter, gate, utility and de-esser, and of its
compressor while that listens to another track, in C++. It is not published yet.

It is written once for two engines. The app runs it as WebAssembly in an audio worklet, through
`effect-voices.ts`. The native engine compiles `effects.cpp` and uses `effects.h`. Both give the
same samples.

## Use it

This runs a sound through the distortion in Node:

```ts
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { BLOCK_FRAMES, EffectVoices } from "@composer/effects/effect-voices";

const wasm = await readFile(fileURLToPath(import.meta.resolve("@composer/effects/effects.wasm")));
const voices = new EffectVoices(await WebAssembly.compile(wasm));
const distortion = voices.start("distortion", 48_000);

const input = Float32Array.from({ length: 48_000 }, (_, i) => 0.2 * Math.sin(i / 20));
const left = new Float32Array(input.length);
const right = new Float32Array(input.length);
for (let at = 0; at + BLOCK_FRAMES <= input.length; at += BLOCK_FRAMES) {
  const block = (samples: Float32Array) => samples.subarray(at, at + BLOCK_FRAMES);
  // Drive in dB, tone in Hz, amount
  distortion.process([24, 5000, 1], [block(input), block(input)], [block(left), block(right)]);
}
distortion.release();
```

- Every block has 128 samples, which is what an audio worklet gets, and two sides.
- Use one `EffectVoices` for all the effects of a page or worklet, because a browser allows only
  about 125 WebAssembly memories at a time. Each `start` gives you one effect on one sound.
- Pass the settings with every block. They glide to new values, so a turned knob doesn't click.
- `moveTo` puts a chorus, flanger, phaser or tremolo at a place in its cycle, from 0 to 1. Without
  it, they run freely.
- The `ducker` turns a sound down when another one gets loud, such as a bass under a kick. Pass the
  two sides of that other sound after its own two. Without them it changes nothing.
- The limiter and the gate look ahead, so they play 5 ms late, and the ducker 6 ms. `effectLatencyFrames` says how many
  samples other tracks have to wait.

In a browser, compile the module on the page and pass it to an audio worklet. Composer does that in
[`effect-node.ts`](../../apps/desktop/src/renderer/lib/audio/effect-node.ts) and
[`effect.worklet.ts`](../../apps/desktop/src/renderer/lib/audio/effect.worklet.ts).

## Recipes

A recipe is an effect made of small blocks, such as a filter, an echo line or a slow drift. It is a
list of numbers and never code, so how much work and memory it takes is known before it plays.
`compileRecipe` in `@composer/song/recipe-program` makes that list from a readable recipe and checks
it, and [`recipe.cpp`](src/recipe.cpp) plays it:

```ts
const voice = voices.startRecipe(compileRecipe(recipe), 48_000);
voice.process(knobs, [left, right], [outLeft, outRight], { frame: 0, framesPerBeat: 24_000 });
```

- `frame` is where the block is in the song, or null while the song stands still. Movement and noise
  follow from it, so a song sounds the same in playback and in an export. Only movement whose own
  rate changes depends on where playback started.
- Loops only go through echo lines. Those have a ceiling, and so does the output, at +6 dBFS. Where a
  number breaks anyway, the sound from before the effect goes through.
- `carry` takes the echoes and the reverb along to a changed version of a recipe. Both voices have to
  come from the same `EffectVoices` and have the same sample rate, or it does nothing.

To add a block, add it to `recipe.h`, `recipe.cpp`, and `recipes.ts` and `recipe-program.ts` in
`packages/song/src`, in the same order.

## Settings

In this order. Amounts, depth, feedback, warmth and spread go from 0 to 1, and feedback only to 0.9.

| Effect | Settings |
| --- | --- |
| `distortion` | Drive (0 to 48 dB), tone (500 to 16,000 Hz), amount |
| `saturator` | Drive (0 to 30 dB), warmth, amount |
| `bitcrusher` | Bits (2 to 16), sample rate (1,000 to 40,000 Hz), amount |
| `chorus` | Rate (0.1 to 5 Hz), depth, amount |
| `flanger`, `phaser` | Rate (0.05 to 5 Hz), depth, feedback, amount |
| `tremolo` | Rate (0.1 to 16 Hz), depth, spread from side to side |
| `limiter` | Gain (0 to 24 dB), ceiling (-12 to 0 dB), release (0.01 to 1 s) |
| `gate` | Threshold (-60 to 0 dB), release (0.02 to 1 s), floor (-60 to 0 dB) |
| `utility` | Gain (-36 to 36 dB), width (0 is mono, 1 leaves it, 2 is twice as wide), then switches of 0 or 1: mono, flip left, flip right |
| `deesser` | Frequency (2,000 to 12,000 Hz), threshold (-60 to 0 dB), the most it turns down (0 to 24 dB) |
| `ducker` | Threshold (-60 to 0 dB), ratio (1 to 20), attack (0.001 to 0.1 s), release (0.01 to 1 s), knee (0 to 40 dB) |

These are the ranges of Composer's knobs. `TRACK_INSERT_PARAM_SPECS` in `@composer/song` has them
with their defaults, the ducker's under `compressor`. The effects don't check them.

## Working on it

`src/effects.wasm` is committed, so you only need a compiler to change the C++:

- `npx nx run effects:build-wasm` builds it again. A test fails if you forget. It needs a clang that
  can build WebAssembly. Apple's can't, so on a Mac run `brew install llvm lld` and set `CXX` to
  Homebrew's `clang++`.
- `npx nx run effects:compare-native` checks that your own processor gives the same samples. Any
  clang will do.

To add an effect, add it to `effects.h`, `effects.cpp` and `EFFECT_TYPES`, then give it settings in
`packages/song/src/track-inserts.ts`, in the same order.

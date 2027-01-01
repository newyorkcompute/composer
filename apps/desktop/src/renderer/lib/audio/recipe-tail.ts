import { BLOCK_FRAMES, EffectVoices } from "@composer/effects/effect-voices";
import { recipeKnobValue } from "@composer/song/recipe-knobs";
import type { Recipe } from "@composer/song/recipes";
import type { RecipeInsert } from "@composer/song/track-inserts";
import { effectsBytes } from "./effect-node";
import { recipeProgram } from "./recipe-programs";

/** Low, because only how long it takes counts. */
const SAMPLE_RATE = 12_000;
/** Longer than any echo line. */
const LINE_SECONDS = 3;
const STRETCHES = 4;
const BURST_SECONDS = 0.05;
/** What is this much quieter than the sound that caused it is no longer heard. */
const QUIET = 0.001;
const MAX_TAIL_SECONDS = 60;
/** For all effects of a song together. It takes a few seconds. */
const MAX_WORK = 12_000;
/** Listening takes some time of its own, about as much as this many blocks. */
const BLOCKS_OF_OVERHEAD = 10;

let voices: EffectVoices | undefined;

/** Echo lines can feed each other in a circle, so a stretch has every echo in it only if it is as long as all of them. */
export const secondsForEveryEcho = (recipe: Recipe, lineSeconds: number): number =>
  lineSeconds * Math.max(1, new Set(recipe.blocks.flatMap((block) => ("line" in block ? [block.line] : []))).size);

/**
 * Whether the effect can be silent for a whole stretch while an echo is still inside it: a slow
 * movement can close its output and open it again, and so can one that waits for quiet.
 */
const canComeBack = (recipe: Recipe, secondsPerBeat: number, stretchSeconds: number): boolean =>
  recipe.blocks.some((block) => {
    if (block.block === "follow") return 5 * block.release > stretchSeconds;
    if (block.block !== "lfo") return false;
    if (typeof block.rate !== "number") return true;
    const turnSeconds = (block.per === "beat" ? secondsPerBeat : 1) / Math.abs(block.rate);
    return turnSeconds > stretchSeconds;
  });

/** Each side gets another sound, because an effect can play only what differs between them. */
const BURST_PERIODS = [24, 34];

/** The loudest difference that a burst of sound makes in each stretch, and when it was last heard. */
function listen(insert: RecipeInsert, secondsPerBeat: number, stretchSeconds: number) {
  voices ??= new EffectVoices(new WebAssembly.Module(effectsBytes()));
  const program = recipeProgram(insert.recipe);
  const knobs = insert.recipe.knobs.map((knob) => recipeKnobValue(insert, knob));
  const place = { frame: null, framesPerBeat: secondsPerBeat * SAMPLE_RATE };
  const runs = [0.5, 0].map((level) => ({
    level,
    voice: voices!.startRecipe(program, SAMPLE_RATE),
    output: [new Float32Array(BLOCK_FRAMES), new Float32Array(BLOCK_FRAMES)],
  }));
  const staysQuiet = !canComeBack(insert.recipe, secondsPerBeat, stretchSeconds);
  const peaks = Array.from({ length: STRETCHES }, () => 0);
  let lastHeard = 0;
  let frame = 0;
  for (; frame < STRETCHES * stretchSeconds * SAMPLE_RATE; frame += BLOCK_FRAMES) {
    for (const { level, voice, output } of runs) {
      const bursts = BURST_PERIODS.map((period) =>
        frame < BURST_SECONDS * SAMPLE_RATE
          ? Float32Array.from({ length: BLOCK_FRAMES }, (_, index) =>
              (frame + index) % period < period / 2 ? level : -level,
            )
          : undefined,
      );
      voice.process(knobs, bursts, output, place);
    }
    const [sound, rest] = runs.map(({ output }) => output);
    let peak = 0;
    for (const [side, samples] of sound!.entries()) {
      for (const [index, sample] of samples.entries()) peak = Math.max(peak, Math.abs(sample - rest![side]![index]!));
    }
    const seconds = frame / SAMPLE_RATE;
    const stretch = Math.min(STRETCHES - 1, Math.floor(seconds / stretchSeconds));
    // Every echo would have come back by now.
    if (staysQuiet && stretch > 0 && peaks[stretch - 1]! <= QUIET) break;
    peaks[stretch] = Math.max(peaks[stretch]!, peak);
    if (peak > QUIET) lastHeard = seconds + BLOCK_FRAMES / SAMPLE_RATE;
  }
  for (const { voice } of runs) voice.release();
  return { peaks, lastHeard, listenedSeconds: frame / SAMPLE_RATE };
}

interface Tail {
  seconds: number;
  /** How much was listened to: the seconds, times the blocks that play. */
  work: number;
}

function measure(insert: RecipeInsert, secondsPerBeat: number): Tail {
  const stretchSeconds = secondsForEveryEcho(insert.recipe, LINE_SECONDS);
  const { peaks, lastHeard, listenedSeconds } = listen(insert, secondsPerBeat, stretchSeconds);
  const work = listenedSeconds * (BLOCKS_OF_OVERHEAD + insert.recipe.blocks.length);
  const [before, last] = [peaks.at(-2)!, peaks.at(-1)!];
  if (last <= QUIET) return { work, seconds: Math.max(0, lastHeard - BURST_SECONDS) };
  // It still rings, so it goes on getting quieter as fast as it did. The last peak is from early in its stretch.
  const fade = Math.log(before / last) / stretchSeconds;
  const rest = fade > 0 ? Math.log(last / QUIET) / fade : Infinity;
  return { work, seconds: Math.min(MAX_TAIL_SECONDS, (STRETCHES - 1) * stretchSeconds + rest) };
}

/** By what the effect is, because each of its copies is an object of its own once a song is opened again. */
const measured = new Map<string, Tail>();

let workLeft = MAX_WORK;
let counted = new Set<string>();

/**
 * Call it before measuring the effects of a song. A song can come from someone else, and have so many
 * heavy effects that listening to them all would take minutes. Known tails count as well, so that
 * every export of a song is as long as the first.
 */
export function startMeasuringTails(): void {
  workLeft = MAX_WORK;
  counted = new Set();
}

/**
 * How long a described effect rings on after its input stops, found by listening to it. Past the most
 * work for one song, it is the longest that it can be, so that no echo is cut off.
 */
export function recipeTailSeconds(insert: RecipeInsert, secondsPerBeat: number): number {
  const key = JSON.stringify([secondsPerBeat, insert.recipe, insert.values]);
  const before = measured.get(key);
  if (before && counted.has(key)) return before.seconds;
  if (workLeft <= 0) return MAX_TAIL_SECONDS;
  const tail = before ?? measure(insert, secondsPerBeat);
  measured.set(key, tail);
  counted.add(key);
  workLeft -= tail.work;
  return tail.seconds;
}

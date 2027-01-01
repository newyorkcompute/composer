import { BLOCK_FRAMES, EffectVoices } from "@composer/effects/effect-voices";
import { recipeKnobValue } from "@composer/song/recipe-knobs";
import type { RecipeInsert } from "@composer/song/track-inserts";
import { effectsBytes } from "./effect-node";
import { recipeProgram } from "./recipe-programs";

/** Low, because only how long it takes counts. */
const SAMPLE_RATE = 12_000;
/** Longer than any echo line, so each stretch has every echo in it. */
const STRETCH_SECONDS = 3;
const STRETCHES = 4;
const BURST_SECONDS = 0.05;
/** What is this much quieter than the sound that caused it is no longer heard. */
const QUIET = 0.001;
const MAX_TAIL_SECONDS = 60;

let voices: EffectVoices | undefined;

/** The loudest difference that a burst of sound makes in each stretch, and when it was last heard. */
function listen(insert: RecipeInsert, secondsPerBeat: number) {
  voices ??= new EffectVoices(new WebAssembly.Module(effectsBytes()));
  const program = recipeProgram(insert.recipe);
  const knobs = insert.recipe.knobs.map((knob) => recipeKnobValue(insert, knob));
  const place = { frame: null, framesPerBeat: secondsPerBeat * SAMPLE_RATE };
  const runs = [0.5, 0].map((level) => ({
    level,
    voice: voices!.startRecipe(program, SAMPLE_RATE),
    output: [new Float32Array(BLOCK_FRAMES), new Float32Array(BLOCK_FRAMES)],
  }));
  const peaks = Array.from({ length: STRETCHES }, () => 0);
  let lastHeard = 0;
  for (let frame = 0; frame < STRETCHES * STRETCH_SECONDS * SAMPLE_RATE; frame += BLOCK_FRAMES) {
    for (const { level, voice, output } of runs) {
      const burst =
        frame < BURST_SECONDS * SAMPLE_RATE
          ? Float32Array.from({ length: BLOCK_FRAMES }, (_, index) => ((frame + index) % 24 < 12 ? level : -level))
          : undefined;
      voice.process(knobs, [burst, burst], output, place);
    }
    const [sound, rest] = runs.map(({ output }) => output);
    let peak = 0;
    for (const [side, samples] of sound!.entries()) {
      for (const [index, sample] of samples.entries()) peak = Math.max(peak, Math.abs(sample - rest![side]![index]!));
    }
    const seconds = frame / SAMPLE_RATE;
    const stretch = Math.floor(seconds / STRETCH_SECONDS);
    peaks[stretch] = Math.max(peaks[stretch]!, peak);
    if (peak > QUIET) lastHeard = seconds + BLOCK_FRAMES / SAMPLE_RATE;
  }
  for (const { voice } of runs) voice.release();
  return { peaks, lastHeard };
}

function measure(insert: RecipeInsert, secondsPerBeat: number): number {
  const { peaks, lastHeard } = listen(insert, secondsPerBeat);
  const [before, last] = [peaks.at(-2)!, peaks.at(-1)!];
  if (last <= QUIET) return Math.max(0, lastHeard - BURST_SECONDS);
  // It still rings, so it goes on getting quieter as fast as it did. The last peak is from early in its stretch.
  const fade = Math.log(before / last) / STRETCH_SECONDS;
  const rest = fade > 0 ? Math.log(last / QUIET) / fade : Infinity;
  return Math.min(MAX_TAIL_SECONDS, (STRETCHES - 1) * STRETCH_SECONDS + rest);
}

const measured = new WeakMap<RecipeInsert["recipe"], Map<string, number>>();

/** How long a described effect rings on after its input stops, found by listening to it. */
export function recipeTailSeconds(insert: RecipeInsert, secondsPerBeat: number): number {
  const { recipe, values } = insert;
  const known = measured.get(recipe) ?? new Map<string, number>();
  measured.set(recipe, known);
  const key = JSON.stringify([secondsPerBeat, values]);
  const seconds = known.get(key) ?? measure(insert, secondsPerBeat);
  known.set(key, seconds);
  return seconds;
}

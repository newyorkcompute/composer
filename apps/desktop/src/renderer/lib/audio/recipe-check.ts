import { BLOCK_FRAMES, EffectVoices } from "@composer/effects/effect-voices";
import { createRecipeInsert, recipeKnobValue } from "@composer/song/recipe-knobs";
import type { Recipe, RecipeKnob } from "@composer/song/recipes";
import type { RecipeInsert } from "@composer/song/track-inserts";
import { effectsBytes } from "./effect-node";
import { recipeProgram } from "./recipe-programs";
import { secondsForEveryEcho } from "./recipe-tail";

/** High enough for what makes an effect loud, and quick to play. */
const SAMPLE_RATE = 24_000;
const SOUND_SECONDS = 1.5;
/** Longer than any echo line. */
const LINE_SECONDS = 2.6;
const SILENT = 0.0005;
/** What is this much quieter than the sound itself is no change that one hears. */
const UNCHANGED = 0.003;
/** An echo that comes back with less than this of itself dies away. */
const STAYS = 0.985;
const TOO_LOUD_FOR_A_REST = 0.01;
const TOO_MUCH_OFFSET = 0.05;
const LEVEL_TO_MEASURE = 0.1;

const SILENCE: Sides = [new Float32Array(0), new Float32Array(0)];

const LEVELS = { min: 0.05, max: 8 };

type Sides = [left: Float32Array, right: Float32Array];
type Values = RecipeInsert["values"];

let voices: EffectVoices | undefined;
let testSound: Sides | undefined;

const framesOf = (seconds: number) => Math.ceil((seconds * SAMPLE_RATE) / BLOCK_FRAMES) * BLOCK_FRAMES;

/** Low, middle and high notes that are struck four times a second, a little different on each side. */
function soundToTest(): Sides {
  let noise = 1;
  const sideOf = (detune: number) =>
    Float32Array.from({ length: framesOf(SOUND_SECONDS) }, (_, frame) => {
      const seconds = frame / SAMPLE_RATE;
      const struck = Math.exp(-6 * (seconds % 0.25));
      noise = (noise * 48_271) % 2_147_483_647;
      const tones = [[70, 0.3], [330, 0.2], [1250, 0.12], [5200, 0.06]] as const;
      const notes = tones.reduce(
        (sum, [hz, level]) => sum + level * Math.sin(2 * Math.PI * hz * detune * seconds),
        0,
      );
      return struck * (notes + 0.1 * (noise / 1_073_741_824 - 1));
    });
  testSound ??= [sideOf(1), sideOf(1.003)];
  return testSound;
}

const restFramesOf = (recipe: Recipe) => framesOf(secondsForEveryEcho(recipe, LINE_SECONDS));

/** Plays the test sound, or silence, and then silence. Each rest has every echo in it. */
function play(recipe: Recipe, values: Values, secondsPerBeat: number, rests: number, input?: Sides): Sides {
  voices ??= new EffectVoices(new WebAssembly.Module(effectsBytes()));
  const voice = voices.startRecipe(recipeProgram(recipe), SAMPLE_RATE);
  const insert = { ...createRecipeInsert(recipe), values };
  const knobs = recipe.knobs.map((knob) => recipeKnobValue(insert, knob));
  const length = framesOf(SOUND_SECONDS) + rests * restFramesOf(recipe);
  const output: Sides = [new Float32Array(length), new Float32Array(length)];
  for (let frame = 0; frame < length; frame += BLOCK_FRAMES) {
    const blockOf = (side: Float32Array) => side.subarray(frame, frame + BLOCK_FRAMES);
    const sound = input && frame < input[0].length ? input.map(blockOf) : [];
    voice.process(knobs, sound, output.map(blockOf), { frame, framesPerBeat: secondsPerBeat * SAMPLE_RATE });
  }
  voice.release();
  return output;
}

const energyOf = (sides: Sides) =>
  sides.reduce((sum, side) => side.reduce((total, sample) => total + sample * sample, sum), 0);
/** How far from zero the side is that sits furthest from it. */
const offsetOf = (sides: Sides) =>
  Math.max(...sides.map((side) => Math.abs(side.reduce((sum, sample) => sum + sample, 0) / side.length)));

/** The loudest difference between two sounds, in some of their samples. */
function difference(one: Sides, other: Sides, from = 0, to = one[0].length): number {
  let most = 0;
  for (const [side, samples] of one.entries()) {
    for (let frame = from; frame < to; frame += 1) {
      most = Math.max(most, Math.abs(samples[frame]! - (other[side]![frame] ?? 0)));
    }
  }
  return most;
}

/** Whether what the sound left behind in a loop never fades. Noise of the effect's own doesn't count. */
function staysForGood(recipe: Recipe, values: Values, secondsPerBeat: number): boolean {
  const heard = play(recipe, values, secondsPerBeat, 2, soundToTest());
  const start = framesOf(SOUND_SECONDS);
  const middle = start + restFramesOf(recipe);
  const staysNextTo = (other: Sides) => {
    const last = difference(heard, other, middle);
    return last > TOO_LOUD_FOR_A_REST && last > STAYS * difference(heard, other, start, middle);
  };
  return staysNextTo(SILENCE) && staysNextTo(play(recipe, values, secondsPerBeat, 2));
}

const allAt = (knobs: Recipe["knobs"], end: "min" | "max"): Values =>
  Object.fromEntries(knobs.map((knob) => [knob.id, knob[end]]));

/** All knobs as they start, all the way up, all the way down, and each one all the way up. */
function placesToTry(knobs: Recipe["knobs"]): { where: string; values: Values }[] {
  return [
    { where: "with its knobs as they start", values: {} },
    ...knobs.map(({ id, name, max }) => ({ where: `with “${name}” all the way up`, values: { [id]: max } })),
    { where: "with all knobs all the way up", values: allAt(knobs, "max") },
    { where: "with all knobs all the way down", values: allAt(knobs, "min") },
  ];
}

/** Whether turning a knob is heard. Another knob can hide it, such as a mix that is all the way down. */
function changesSound(recipe: Recipe, { id, min, max }: RecipeKnob, secondsPerBeat: number): boolean {
  const places = [{}, allAt(recipe.knobs, "max"), allAt(recipe.knobs, "min")];
  return places.some((others) => {
    const [low, high] = [min, max].map((value) =>
      play(recipe, { ...others, [id]: value }, secondsPerBeat, 1, soundToTest()),
    );
    return difference(low!, high!) >= SILENT;
  });
}

/** So that the window can draw in between. */
const pause = () => new Promise((resolve) => setTimeout(resolve));

export type RecipeCheck = { ok: true; recipe: Recipe } | { ok: false; problem: string };

/**
 * Plays a new effect before anyone hears it. Without a level of its own, it gets the one at which it
 * is as loud as the sound that goes in. It takes about a second, with pauses for the window.
 */
export async function checkRecipe(
  { level, ...rest }: Omit<Recipe, "level"> & { level?: number },
  { secondsPerBeat, startsUnchanged = false }: { secondsPerBeat: number; startsUnchanged?: boolean },
): Promise<RecipeCheck> {
  const sound = soundToTest();
  // Quiet, so that it stays below the ceiling.
  const measured: Recipe = { ...rest, level: LEVEL_TO_MEASURE };
  const heard = play(measured, {}, secondsPerBeat, 1, sound);
  if (difference(heard, SILENCE) / LEVEL_TO_MEASURE < SILENT) {
    return { ok: false, problem: "Nothing comes out of it. Check what goes into the output, and how loud each part is." };
  }
  if (offsetOf(heard) / LEVEL_TO_MEASURE > TOO_MUCH_OFFSET) {
    return { ok: false, problem: "Its sound sits above or below zero, which costs loudness and clicks. Add movement to the sound by multiplying, or end with a highpass at 20 Hz." };
  }
  const matched = LEVEL_TO_MEASURE * Math.sqrt(energyOf(sound) / energyOf(heard));
  const recipe: Recipe = {
    ...rest,
    level: level ?? Number(Math.min(LEVELS.max, Math.max(LEVELS.min, matched)).toFixed(3)),
  };
  const isHeard = (values: Values) =>
    difference(play(recipe, values, secondsPerBeat, 1, sound), sound) >= UNCHANGED;
  if (!startsUnchanged && !isHeard({})) {
    return { ok: false, problem: "With its knobs as they start, the sound stays as it was. Have them start where the effect is easy to hear, or set startsUnchanged if that is what the user wants." };
  }
  if (startsUnchanged && !placesToTry(rest.knobs).some(({ values }) => isHeard(values))) {
    return { ok: false, problem: "The sound stays as it was wherever its knobs are." };
  }
  for (const knob of rest.knobs) {
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- one after the other, with a pause each
    await pause();
    if (!changesSound(recipe, knob, secondsPerBeat)) {
      return { ok: false, problem: `Turning “${knob.name}” changes nothing that one can hear. Use it in a block that reaches the output, or leave it out.` };
    }
  }
  for (const { where, values } of placesToTry(rest.knobs)) {
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- one after the other, with a pause each
    await pause();
    if (staysForGood(recipe, values, secondsPerBeat)) {
      return { ok: false, problem: `It never fades away ${where}. Have each loop come back with less than 0.95 of itself.` };
    }
  }
  return { ok: true, recipe };
}

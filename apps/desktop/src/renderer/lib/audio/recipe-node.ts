import * as Tone from "tone";
import { recipeKnobValue } from "@composer/song/recipe-knobs";
import type { RecipeInsert } from "@composer/song/track-inserts";
import { BLOCK_FRAMES } from "@composer/effects/effect-voices";
import { justBefore, startWorkletEffect } from "./effect-node";
import { MAX_PLACE_MOVES, PLACE_PART, STANDS_STILL } from "./recipe-place";
import { recipeProgram } from "./recipe-programs";

/** An effect that someone described in words, in the audio thread. */
export function createRecipeNode(insert: RecipeInsert, secondsPerBeat: number) {
  const { recipe } = insert;
  const { sampleRate } = Tone.getContext();
  const input = new Tone.Gain(1);
  const knobs = recipe.knobs.map((knob) => new Tone.Signal<"number">(recipeKnobValue(insert, knob)));
  const place = new Tone.Signal<"number">(0);
  const placeHigh = new Tone.Signal<"number">(STANDS_STILL);
  const framesPerBeat = new Tone.Signal<"number">(secondsPerBeat * sampleRate);
  let moves = 0;

  /** The audio thread starts to count at the first block from this time on. */
  const moveTo = (songFrame: number | null, audioTime: number) => {
    moves = (moves % MAX_PLACE_MOVES) + 1;
    const time = justBefore(audioTime);
    for (const signal of [place, placeHigh]) signal.cancelScheduledValues(time);
    place.setValueAtTime(moves * PLACE_PART + ((songFrame ?? 0) % PLACE_PART), time);
    placeHigh.setValueAtTime(songFrame === null ? STANDS_STILL : Math.floor(songFrame / PLACE_PART), time);
  };

  const parameters = new Map([
    ...knobs.map((signal, index) => [`knob${index}`, signal] as const),
    ["place", place],
    ["placeHigh", placeHigh],
    ["framesPerBeat", framesPerBeat],
  ]);
  return {
    input,
    ...startWorkletEffect("recipe", { program: recipeProgram(recipe) }, [input], parameters),
    knobs,
    song: {
      play(songSeconds: number, startTime: number, endTime: number): void {
        const startFrame = startTime * sampleRate;
        const blockFrame = Math.ceil((startFrame - 0.5) / BLOCK_FRAMES) * BLOCK_FRAMES;
        moveTo(Math.max(0, Math.round(songSeconds * sampleRate + blockFrame - startFrame)), blockFrame / sampleRate);
        moveTo(null, endTime);
      },
      stop: (audioTime: number) => moveTo(null, audioTime),
    },
    update(_insert: RecipeInsert, nextSecondsPerBeat: number): void {
      framesPerBeat.value = nextSecondsPerBeat * sampleRate;
    },
  };
}

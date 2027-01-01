import { recipeShapeSchema } from "@composer/song/recipes";
import { z } from "zod";

/**
 * Every message to the model carries this for each input, so it is short. `recipeSchema` then checks
 * how large the numbers are and how the names are written.
 */
const signal = z
  .union([
    z.number(),
    z.string(),
    z.object({
      knob: z.string(),
      from: z.number().optional(),
      to: z.number().optional(),
      curve: z.enum(["straight", "even"]).optional(),
    }),
  ])
  .optional();
const number = z.number().optional();

/**
 * One kind of block for all of them, because a list of 24 kinds is long and Gemini handles it badly.
 * `recipeSchema` then checks what each kind needs, and says what is wrong.
 */
const blockInputSchema = z.object({
  id: z.string().min(1).max(32),
  block: z.string().min(1).max(16).describe("A kind from the list in the tool's description."),
  in: signal,
  a: signal,
  b: signal,
  amount: signal,
  hz: signal,
  db: signal,
  drive: signal,
  bits: signal,
  rate: signal,
  seconds: signal,
  keep: signal,
  place: signal,
  line: z.string().min(1).max(32).optional(),
  shape: z.enum(["sine", "triangle", "ramp", "square", "drift"]).optional(),
  per: z.enum(["second", "beat"]).optional(),
  spread: number,
  peak: number,
  lean: number,
  times: number,
  plus: number,
  low: number,
  high: number,
  attack: number,
  release: number,
  size: number,
  bright: number,
});

const { name, knobs, output } = recipeShapeSchema.shape;

export const effectRecipeInputSchema = z.object({
  name: name.describe("2 or 3 words in the spirit of what the user asked for. Never the name of a real product."),
  knobs: knobs.describe(
    "3 to 6 are easy to grasp, named for what one hears. value is where each starts, and should already sound like what was asked for.",
  ),
  blocks: z.array(blockInputSchema).min(1).max(64),
  output: output.describe("The id of the block that is heard."),
  level: z
    .number()
    .optional()
    .describe("Leave it out to have Composer make the effect about as loud as the sound without it."),
  startsUnchanged: z
    .boolean()
    .optional()
    .describe("Set it only when the sound should stay as it is until a knob is turned, such as a filter that does nothing in the middle."),
});

export type EffectRecipeInput = z.infer<typeof effectRecipeInputSchema>;

/** How to write one. The tests check that the example can be played. */
export const EFFECT_RECIPE_GUIDE = `The effect is a list of blocks. Each has an id of letters and digits and a kind (block), and can use the blocks above it. An input is a number, the id of an earlier block, "in" for the sound that comes in, or a knob: {"knob":"tone","from":300,"to":8000,"curve":"even"} goes from 300 to 8000 as the knob turns ("even" is for frequencies and drive), and {"knob":"tone"} is the knob's own value. Every input below is one of these, except those marked with =, which are plain numbers.
Math: add a b; multiply a b; mix a b amount (0 is a, 1 is b); range in =times =plus =low =high (in * times + plus, kept within low and high); gain in db; beats in (beats to seconds).
Movement, from -1 to 1: lfo rate, shape, per ("second" or "beat"), =spread (0.5 sets the sides against each other); noise; follow in =attack =release (how loud a sound is, from 0).
Tone: lowpass, highpass, bandpass in hz =peak (0 to 1); saturate in drive (1 to 250) =lean (0 to 1, warmer); crush in bits; hold in hz (lower sample rate).
Space: write line in, and read line seconds (0.001 to 2.5), which plays what was written to the line that long ago (line is a name you choose, the same in both); reverb in keep (0.5 is short, 0.97 very long) =size (0.1 to 2) =bright (0 to 1); pitch in =times (2 is an octave up); swap in (left and right); width in amount; pan in place (-1 to 1).
Only an echo loops: read a line, change the sound, multiply it by less than 1, add "in", and write that to the same line. A read can come before its write. Wobble is a slow lfo of a few thousandths of a second added to the seconds of a read. Chorus and flanging are short, moving reads mixed with "in".
At most 8 knobs, 4 lines, 4 saturate, 3 reverb and 3 pitch blocks. Units of a knob are "", "%" (0 to 1), "dB", "Hz", "s", "beats" and ":1". Give a knob choices if it should jump between a few values, such as note lengths. End with a mix of "in" and the changed sound, with a knob for the amount, unless the whole sound should change.
Example, a dark echo: {"name":"Night Echo","knobs":[{"id":"time","name":"Time","min":0.25,"max":1,"value":0.75,"unit":"beats","choices":[0.25,0.5,0.75,1]},{"id":"repeats","name":"Repeats","min":0,"max":1,"value":0.5,"unit":"%"},{"id":"mix","name":"Mix","min":0,"max":1,"value":0.35,"unit":"%"}],"blocks":[{"id":"time","block":"beats","in":{"knob":"time"}},{"id":"echo","block":"read","line":"tape","seconds":"time"},{"id":"dark","block":"lowpass","in":"echo","hz":2400},{"id":"back","block":"multiply","a":"dark","b":{"knob":"repeats","from":0,"to":0.9}},{"id":"fed","block":"add","a":"in","b":"back"},{"id":"tape","block":"write","line":"tape","in":"fed"},{"id":"out","block":"mix","a":"in","b":"dark","amount":{"knob":"mix"}}],"output":"out"}`;

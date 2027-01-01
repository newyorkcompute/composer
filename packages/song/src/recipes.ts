import { z } from "zod";

/**
 * An effect that someone described in words: a few knobs, and a list of small blocks that says what
 * goes into each. It is plain data and never code. `compileRecipe` turns it into what the engines
 * play, and says what is wrong with one that makes no sense.
 */

export const MAX_RECIPE_KNOBS = 8;
const MAX_RECIPE_BLOCKS = 64;

const nameSchema = z.string().regex(/^[a-z][A-Za-z0-9]{0,31}$/, "use letters and digits, such as “wetEcho”");
const numberSchema = z.number().min(-1e6).max(1e6);

const knobSchema = z
  .object({
    /** Never changes, so that values and curves stay with the knob. */
    id: nameSchema,
    name: z.string().trim().min(1).max(24),
    min: numberSchema,
    max: numberSchema,
    /** Where it starts. */
    value: numberSchema,
    /** A percentage goes from 0 to 1. */
    unit: z.enum(["", "%", "dB", "Hz", "s", "beats", ":1"]),
    /** It can only be at one of these, lowest first. */
    choices: z.array(numberSchema).min(2).max(12).readonly().optional(),
  })
  .strict();

/** What a knob does to one input: its own value, or a way from one number to another. */
const knobReachSchema = z
  .object({
    knob: nameSchema,
    from: numberSchema.optional(),
    to: numberSchema.optional(),
    /** "even" passes every octave in the same time, as the ear hears frequencies. */
    curve: z.enum(["straight", "even"]).optional(),
  })
  .strict();

/** A number, the name of an earlier block (or "in", the sound that comes in), or a knob. */
export const recipeSignalSchema = z.union([numberSchema, nameSchema, knobReachSchema]);

const block = <Kind extends string, Shape extends z.ZodRawShape>(kind: Kind, shape: Shape) =>
  z.object({ id: nameSchema, block: z.literal(kind), ...shape }).strict();

const sound = { in: recipeSignalSchema };
const pair = { a: recipeSignalSchema, b: recipeSignalSchema };
const filter = { ...sound, hz: recipeSignalSchema, peak: z.number().min(0).max(1).optional() };
const seconds = z.number().min(0.0001).max(5);

const blockSchema = z.discriminatedUnion("block", [
  block("add", pair),
  block("multiply", pair),
  /** From `a`, at an amount of 0, to `b`, at 1. */
  block("mix", { ...pair, amount: recipeSignalSchema }),
  /** `in` times `times`, plus `plus`, kept from `low` to `high`. */
  block("range", { ...sound, times: numberSchema, plus: numberSchema, low: numberSchema, high: numberSchema }),
  /** Turns a number of beats into seconds. */
  block("beats", sound),
  /** Louder or quieter by this many dB. */
  block("gain", { ...sound, db: recipeSignalSchema }),
  /** Moves from -1 to 1 and back `rate` times a second, or a beat. */
  block("lfo", {
    rate: recipeSignalSchema,
    shape: z.enum(["sine", "triangle", "ramp", "square", "drift"]),
    per: z.enum(["second", "beat"]).optional(),
    /** How far the right side is ahead, in turns. */
    spread: z.number().min(0).max(1).optional(),
  }),
  block("noise", {}),
  block("lowpass", filter),
  block("highpass", filter),
  block("bandpass", filter),
  /** Drive from 1 to 250. Leaning to one side adds even overtones. */
  block("saturate", { ...sound, drive: recipeSignalSchema, lean: z.number().min(0).max(1).optional() }),
  block("crush", { ...sound, bits: recipeSignalSchema }),
  /** Holds each sample until the next is due, `hz` times a second. */
  block("hold", { ...sound, hz: recipeSignalSchema }),
  /** How loud a sound is, from 0. */
  block("follow", { ...sound, attack: seconds, release: seconds }),
  /** What went into an echo line this many seconds ago, from 0.0008 to 2.5. */
  block("read", { line: nameSchema, seconds: recipeSignalSchema }),
  block("write", { line: nameSchema, ...sound }),
  /** `keep` is how much is left after each round, up to 0.985. */
  block("reverb", {
    ...sound,
    keep: recipeSignalSchema,
    size: z.number().min(0.1).max(2),
    bright: z.number().min(0).max(1),
  }),
  /** Times 2 is an octave up. */
  block("pitch", { ...sound, times: z.number().min(0.25).max(4) }),
  block("swap", sound),
  /** An amount of 0 is mono, and 2 twice as wide. */
  block("width", { ...sound, amount: recipeSignalSchema }),
  /** From -1, left, to 1, right. */
  block("pan", { ...sound, place: recipeSignalSchema }),
]);

export const recipeShapeSchema = z
  .object({
    name: z.string().trim().min(1).max(40),
    knobs: z.array(knobSchema).max(MAX_RECIPE_KNOBS).readonly(),
    blocks: z.array(blockSchema).min(1).max(MAX_RECIPE_BLOCKS).readonly(),
    /** The block that is heard. */
    output: nameSchema,
    /** Evens out the loudness with the sound before the effect. */
    level: z.number().min(0.05).max(8),
  })
  .strict();

/** Where the knobs of a recipe are, by their ids. */
export const recipeValuesSchema = z.record(nameSchema, numberSchema).readonly();

export type Recipe = z.infer<typeof recipeShapeSchema>;
export type RecipeBlock = Recipe["blocks"][number];
export type RecipeKnob = Recipe["knobs"][number];
export type RecipeSignal = z.infer<typeof recipeSignalSchema>;

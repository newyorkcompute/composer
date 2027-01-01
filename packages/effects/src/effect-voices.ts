/** In the order of the Effect enum in effects.h. */
export const EFFECT_TYPES = [
  "distortion",
  "saturator",
  "chorus",
  "flanger",
  "tremolo",
  "phaser",
  "bitcrusher",
  "limiter",
  "gate",
  "utility",
  "deesser",
  "ducker",
] as const;

export type EffectType = (typeof EFFECT_TYPES)[number];

/**
 * How many samples late an effect plays, because it looks ahead. The same as `latencyFrames` in
 * effects.cpp, for code that has no instance of it. Other devices are not late.
 */
export function effectLatencyFrames(type: string, sampleRate: number): number {
  if (type === "ducker") return Math.floor((sampleRate * 6) / 1000);
  return type === "limiter" || type === "gate" ? Math.floor(sampleRate / 200) : 0;
}

/** The most settings an effect has. */
export const MAX_EFFECT_SETTINGS = 5;

/** How many samples are processed at a time. It is what an audio worklet gets. */
export const BLOCK_FRAMES = 128;

/** What the program of a recipe can have at most. The same as in recipe.h. */
const MAX_PROGRAM_VALUES = 2 + 128 * 8;
const MAX_RECIPE_KNOBS = 8;

const SIDES = 2;
/** The ducker gets both sides of another sound too. */
const MAX_INPUT_SIDES = 2 * SIDES;
const FLOAT_BYTES = 4;
const PAGE_BYTES = 65_536;
const ALIGNMENT = 16;

/** What effects.cpp exports. Voices and samples are addresses in its memory. */
interface EffectsModule {
  memory: WebAssembly.Memory;
  __heap_base: WebAssembly.Global<"i32">;
  voiceBytes(): number;
  start(voice: number, effect: number, sampleRate: number): void;
  moveTo(voice: number, turns: number): void;
  process(voice: number, settings: number, input: number, output: number, frames: number): void;
  recipeBytes(program: number, values: number, sampleRate: number): number;
  startRecipe(voice: number, program: number, sampleRate: number): void;
  carryRecipe(voice: number, other: number): void;
  processRecipe(
    voice: number,
    knobs: number,
    input: number,
    output: number,
    frames: number,
    songFrame: number,
    framesPerBeat: number,
  ): void;
}

/** One effect at work on one stereo sound. */
export interface EffectVoice {
  /** Puts a moving effect at a place in its cycle, from 0 to 1. */
  moveTo(turns: number): void;
  /**
   * Writes one block. A missing input is silence. The ducker takes four: both sides of its sound,
   * then both of the one that it listens to.
   */
  process(
    settings: ArrayLike<number>,
    input: readonly (Float32Array | undefined)[],
    output: readonly Float32Array[],
  ): void;
  /** Gives its memory to the next voice. */
  release(): void;
}

/** So that a voice which grows bit by bit reuses memory. At most a quarter of it is more than needed. */
function roomFor(bytes: number): number {
  const step = 2 ** Math.max(4, Math.floor(Math.log2(bytes)) - 2);
  return Math.ceil(bytes / step) * step;
}

/** Where a block is in the song. */
export interface SongPlace {
  /** Null while the song stands still. */
  frame: number | null;
  framesPerBeat: number;
}

/** An effect that someone described in words, at work on one stereo sound. See recipe.h. */
export interface RecipeVoice {
  /** Writes one block. A missing input is silence. */
  process(
    knobs: ArrayLike<number>,
    input: readonly (Float32Array | undefined)[],
    output: readonly Float32Array[],
    place: SongPlace,
  ): void;
  /**
   * Goes on from how `other` sounds now. Of another version of the recipe, only the echoes go along.
   * Does nothing if `other` comes from another `EffectVoices` or has another sample rate.
   */
  carry(other: RecipeVoice): void;
  /** Gives its memory to the next voice. */
  release(): void;
}

/**
 * Runs any number of effects in one WebAssembly instance. An instance for each would reach the
 * browser's limit at a few hundred.
 */
export class EffectVoices {
  private readonly effects: EffectsModule;
  /** The settings of an effect, or the knobs of a recipe. */
  private readonly settingsAt: number;
  private readonly programAt: number;
  private readonly inputAt: number;
  private readonly outputAt: number;
  /** Voices that are no longer used, by the room they have. */
  private readonly free = new Map<number, number[]>();
  private readonly recipeVoices = new WeakMap<RecipeVoice, number>();
  private nextAt: number;
  private floats: Float32Array;

  constructor(module: WebAssembly.Module) {
    this.effects = new WebAssembly.Instance(module).exports as unknown as EffectsModule;
    this.floats = new Float32Array(this.effects.memory.buffer);
    this.nextAt = this.effects.__heap_base.value;
    this.settingsAt = this.reserve(Math.max(MAX_EFFECT_SETTINGS, MAX_RECIPE_KNOBS) * FLOAT_BYTES);
    this.programAt = this.reserve(MAX_PROGRAM_VALUES * FLOAT_BYTES);
    this.inputAt = this.reserve(MAX_INPUT_SIDES * BLOCK_FRAMES * FLOAT_BYTES);
    this.outputAt = this.reserve(SIDES * BLOCK_FRAMES * FLOAT_BYTES);
  }

  start(type: EffectType, sampleRate: number): EffectVoice {
    const bytes = this.effects.voiceBytes();
    const voice = this.allocate(bytes);
    this.effects.start(voice, EFFECT_TYPES.indexOf(type), sampleRate);
    return {
      moveTo: (turns) => this.effects.moveTo(voice, turns),
      process: (settings, input, output) => {
        this.writeInput(settings, input, MAX_INPUT_SIDES);
        this.effects.process(voice, this.settingsAt, this.inputAt, this.outputAt, BLOCK_FRAMES);
        this.readOutput(output);
      },
      release: () => this.release(voice, bytes),
    };
  }

  /** The program comes from `compileRecipe` in `@composer/song`. Throws if it is no good. */
  startRecipe(program: Float32Array, sampleRate: number): RecipeVoice {
    if (program.length > MAX_PROGRAM_VALUES) throw new Error("The recipe is too long");
    this.floats.set(program, this.programAt / FLOAT_BYTES);
    const bytes = this.effects.recipeBytes(this.programAt, program.length, sampleRate);
    if (bytes === 0) throw new Error("The recipe can't be played");
    const voice = this.allocate(bytes);
    this.effects.startRecipe(voice, this.programAt, sampleRate);
    const recipe: RecipeVoice = {
      process: (knobs, input, output, { frame, framesPerBeat }) => {
        this.writeInput(knobs, input, SIDES);
        const songFrame = frame ?? -1;
        this.effects.processRecipe(
          voice,
          this.settingsAt,
          this.inputAt,
          this.outputAt,
          BLOCK_FRAMES,
          songFrame,
          framesPerBeat,
        );
        this.readOutput(output);
      },
      carry: (other) => {
        const known = this.recipeVoices.get(other);
        if (known !== undefined) this.effects.carryRecipe(voice, known);
      },
      release: () => this.release(voice, bytes),
    };
    this.recipeVoices.set(recipe, voice);
    return recipe;
  }

  private writeInput(
    settings: ArrayLike<number>,
    input: readonly (Float32Array | undefined)[],
    sides: number,
  ): void {
    this.floats.set(settings, this.settingsAt / FLOAT_BYTES);
    for (let side = 0; side < sides; side += 1) {
      const at = this.inputAt / FLOAT_BYTES + side * BLOCK_FRAMES;
      const samples = input[side];
      if (samples) this.floats.set(samples, at);
      else this.floats.fill(0, at, at + BLOCK_FRAMES);
    }
  }

  private readOutput(output: readonly Float32Array[]): void {
    for (const [side, samples] of output.entries()) {
      const at = this.outputAt / FLOAT_BYTES + side * BLOCK_FRAMES;
      samples.set(this.floats.subarray(at, at + BLOCK_FRAMES));
    }
  }

  private allocate(bytes: number): number {
    const room = roomFor(bytes);
    return this.free.get(room)?.pop() ?? this.reserve(room);
  }

  private release(voice: number, bytes: number): void {
    const room = roomFor(bytes);
    const free = this.free.get(room);
    if (free) free.push(voice);
    else this.free.set(room, [voice]);
  }

  /** Growing the memory replaces its buffer, so the view of it has to be made again. */
  private reserve(bytes: number): number {
    const { memory } = this.effects;
    const at = Math.ceil(this.nextAt / ALIGNMENT) * ALIGNMENT;
    const missingBytes = at + bytes - memory.buffer.byteLength;
    // Throws when there is no more memory. Then nothing is taken, so a smaller voice can still fit.
    if (missingBytes > 0) memory.grow(Math.ceil(missingBytes / PAGE_BYTES));
    this.nextAt = at + bytes;
    this.floats = new Float32Array(memory.buffer);
    return at;
  }
}

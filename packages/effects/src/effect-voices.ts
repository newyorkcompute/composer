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

/**
 * Runs any number of effects in one WebAssembly instance. An instance for each would reach the
 * browser's limit at a few hundred.
 */
export class EffectVoices {
  private readonly effects: EffectsModule;
  private readonly settingsAt: number;
  private readonly inputAt: number;
  private readonly outputAt: number;
  private readonly voiceBytes: number;
  private readonly free: number[] = [];
  private nextAt: number;
  private floats: Float32Array;

  constructor(module: WebAssembly.Module) {
    this.effects = new WebAssembly.Instance(module).exports as unknown as EffectsModule;
    const blockBytes = SIDES * BLOCK_FRAMES * FLOAT_BYTES;
    this.settingsAt = Math.ceil(this.effects.__heap_base.value / ALIGNMENT) * ALIGNMENT;
    this.inputAt = Math.ceil((this.settingsAt + MAX_EFFECT_SETTINGS * FLOAT_BYTES) / ALIGNMENT) * ALIGNMENT;
    this.outputAt = this.inputAt + MAX_INPUT_SIDES * BLOCK_FRAMES * FLOAT_BYTES;
    this.nextAt = this.outputAt + blockBytes;
    this.voiceBytes = this.effects.voiceBytes();
    this.floats = this.withRoomUntil(this.nextAt);
  }

  start(type: EffectType, sampleRate: number): EffectVoice {
    const voice = this.free.pop() ?? this.allocate();
    this.effects.start(voice, EFFECT_TYPES.indexOf(type), sampleRate);
    return {
      moveTo: (turns) => this.effects.moveTo(voice, turns),
      process: (settings, input, output) => this.process(voice, settings, input, output),
      release: () => this.free.push(voice),
    };
  }

  private process(
    voice: number,
    settings: ArrayLike<number>,
    input: readonly (Float32Array | undefined)[],
    output: readonly Float32Array[],
  ): void {
    this.floats.set(settings, this.settingsAt / FLOAT_BYTES);
    for (let side = 0; side < MAX_INPUT_SIDES; side += 1) {
      const at = this.inputAt / FLOAT_BYTES + side * BLOCK_FRAMES;
      const samples = input[side];
      if (samples) this.floats.set(samples, at);
      else this.floats.fill(0, at, at + BLOCK_FRAMES);
    }
    this.effects.process(voice, this.settingsAt, this.inputAt, this.outputAt, BLOCK_FRAMES);
    for (const [side, samples] of output.entries()) {
      const at = this.outputAt / FLOAT_BYTES + side * BLOCK_FRAMES;
      samples.set(this.floats.subarray(at, at + BLOCK_FRAMES));
    }
  }

  private allocate(): number {
    const voice = this.nextAt;
    this.nextAt += this.voiceBytes;
    this.floats = this.withRoomUntil(this.nextAt);
    return voice;
  }

  /** Growing the memory replaces its buffer, so the view of it has to be made again. */
  private withRoomUntil(end: number): Float32Array {
    const { memory } = this.effects;
    const missingBytes = end - memory.buffer.byteLength;
    if (missingBytes > 0) memory.grow(Math.ceil(missingBytes / PAGE_BYTES));
    return new Float32Array(memory.buffer);
  }
}

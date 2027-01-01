import {
  BLOCK_FRAMES,
  EffectVoices,
  MAX_EFFECT_SETTINGS,
  type EffectType,
  type EffectVoice,
  type RecipeVoice,
} from "@composer/effects/effect-voices";
import { MAX_RECIPE_KNOBS } from "@composer/song/recipes";
import { PLACE_PART, STANDS_STILL } from "./recipe-place";

interface NodeOptions {
  module: WebAssembly.Module;
  /** Where the render ends. Live playback never does. */
  endFrame: number;
}

export interface EffectNodeOptions extends NodeOptions {
  type: EffectType;
}

export interface RecipeNodeOptions extends NodeOptions {
  /** From `compileRecipe` in `@composer/song`. */
  program: Float32Array;
}

// TypeScript's DOM types leave out the audio worklet scope.
declare const sampleRate: number;
declare const currentFrame: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor<Options>(
  name: string,
  processor: new (options: { processorOptions: Options }) => AudioWorkletProcessor,
): void;

const SETTINGS = Array.from({ length: MAX_EFFECT_SETTINGS }, (_, index) => `setting${index}`);
const KNOBS = Array.from({ length: MAX_RECIPE_KNOBS }, (_, index) => `knob${index}`);

/** Each arrives as a signal, which is added to this zero. */
const asParameters = (names: readonly string[]) =>
  names.map((name) => ({ name, defaultValue: 0, automationRate: "k-rate" }));

type Parameters = Record<string, Float32Array>;

const valuesOf = (names: readonly string[], parameters: Parameters) => names.map((name) => parameters[name]![0]!);

let voices: EffectVoices | undefined;
let running = 0;

abstract class VoiceProcessor<Voice extends { release(): void }> extends AudioWorkletProcessor {
  private voice: Voice | null;
  private readonly endFrame: number;

  constructor({ module, endFrame }: NodeOptions, start: (voices: EffectVoices) => Voice) {
    super();
    voices ??= new EffectVoices(module);
    this.voice = start(voices);
    this.endFrame = endFrame;
    running += 1;
    this.port.onmessage = () => this.stop();
    this.port.postMessage("started");
  }

  /**
   * The browser keeps this scope after a render, and allows only about 125 WebAssembly memories
   * at a time. So the last effect to stop lets go of theirs, or later exports would be silent.
   */
  private stop(): void {
    if (!this.voice) return;
    this.voice.release();
    this.voice = null;
    running -= 1;
    if (running === 0) voices = undefined;
  }

  process(inputs: Float32Array[][], [output]: Float32Array[][], parameters: Parameters): boolean {
    if (!this.voice) return false;
    this.play(this.voice, inputs, output!, parameters);
    if (currentFrame + BLOCK_FRAMES < this.endFrame) return true;
    this.stop();
    return false;
  }

  /** Plays one block. An input has no sides while nothing plays into it. */
  protected abstract play(voice: Voice, inputs: Float32Array[][], output: Float32Array[], parameters: Parameters): void;
}

registerProcessor<EffectNodeOptions>(
  "effect",
  class extends VoiceProcessor<EffectVoice> {
    static parameterDescriptors = asParameters([...SETTINGS, "place"]);

    private place = 0;

    constructor({ processorOptions }: { processorOptions: EffectNodeOptions }) {
      super(processorOptions, (all) => all.start(processorOptions.type, sampleRate));
    }

    protected play(
      voice: EffectVoice,
      [sound, other]: Float32Array[][],
      output: Float32Array[],
      parameters: Parameters,
    ): void {
      const place = parameters.place![0]!;
      if (place !== this.place) {
        this.place = place;
        voice.moveTo(place % 1);
      }
      voice.process(valuesOf(SETTINGS, parameters), [sound?.[0], sound?.[1], other?.[0], other?.[1]], output);
    }
  },
);

registerProcessor<RecipeNodeOptions>(
  "recipe",
  class extends VoiceProcessor<RecipeVoice> {
    static parameterDescriptors = asParameters([...KNOBS, "place", "placeHigh", "framesPerBeat"]);

    private place = 0;
    /**
     * Where the next block is in the song. Null while the song stands still. It counts for itself,
     * because `currentFrame` is now and then still that of the block before.
     */
    private songFrame: number | null = null;

    constructor({ processorOptions }: { processorOptions: RecipeNodeOptions }) {
      super(processorOptions, (all) => all.startRecipe(processorOptions.program, sampleRate));
    }

    protected play(
      voice: RecipeVoice,
      [sound]: Float32Array[][],
      output: Float32Array[],
      parameters: Parameters,
    ): void {
      const [place, high, framesPerBeat] = valuesOf(["place", "placeHigh", "framesPerBeat"], parameters);
      if (place !== this.place) {
        this.place = place!;
        this.songFrame = high === STANDS_STILL ? null : high! * PLACE_PART + (place! % PLACE_PART);
      }
      voice.process(valuesOf(KNOBS, parameters), [sound?.[0], sound?.[1]], output, {
        frame: this.songFrame,
        framesPerBeat: framesPerBeat!,
      });
      if (this.songFrame !== null) this.songFrame += BLOCK_FRAMES;
    }
  },
);

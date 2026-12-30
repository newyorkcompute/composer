import {
  BLOCK_FRAMES,
  EffectVoices,
  MAX_EFFECT_SETTINGS,
  type EffectType,
  type EffectVoice,
} from "@composer/effects/effect-voices";

export interface EffectNodeOptions {
  type: EffectType;
  module: WebAssembly.Module;
  /** Where the render ends. Live playback never does. */
  endFrame: number;
}

// TypeScript's DOM types leave out the audio worklet scope.
declare const sampleRate: number;
declare const currentFrame: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(
  name: string,
  processor: new (options: { processorOptions: EffectNodeOptions }) => AudioWorkletProcessor,
): void;

const SETTINGS = Array.from({ length: MAX_EFFECT_SETTINGS }, (_, index) => `setting${index}`);

let voices: EffectVoices | undefined;
let running = 0;

registerProcessor(
  "effect",
  class extends AudioWorkletProcessor {
    // Each arrives as a signal, which is added to this zero.
    static parameterDescriptors = [...SETTINGS, "place"].map((name) => ({
      name,
      defaultValue: 0,
      automationRate: "k-rate",
    }));

    private voice: EffectVoice | null;
    private readonly endFrame: number;
    private place = 0;

    constructor({ processorOptions }: { processorOptions: EffectNodeOptions }) {
      super();
      voices ??= new EffectVoices(processorOptions.module);
      this.voice = voices.start(processorOptions.type, sampleRate);
      this.endFrame = processorOptions.endFrame;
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

    process(
      [sound, other]: Float32Array[][],
      [output]: Float32Array[][],
      parameters: Record<string, Float32Array>,
    ): boolean {
      if (!this.voice) return false;
      const place = parameters.place![0]!;
      if (place !== this.place) {
        this.place = place;
        this.voice.moveTo(place % 1);
      }
      const settings = SETTINGS.map((name) => parameters[name]![0]!);
      // Either has no sides while nothing plays into it.
      const sides = [sound?.[0], sound?.[1], other?.[0], other?.[1]];
      this.voice.process(settings, sides, output!);
      if (currentFrame + BLOCK_FRAMES < this.endFrame) return true;
      this.stop();
      return false;
    }
  },
);

import { LookaheadLimiter } from "./lookahead-limiter";

// TypeScript's DOM types leave out the audio worklet scope.
declare const sampleRate: number;
declare class AudioWorkletProcessor {}
declare function registerProcessor(
  name: string,
  processor: new () => AudioWorkletProcessor,
): void;

registerProcessor(
  "master-limiter",
  class extends AudioWorkletProcessor {
    private readonly limiter = new LookaheadLimiter(sampleRate, 2);

    process([input]: Float32Array[][], [output]: Float32Array[][]): boolean {
      this.limiter.process(input!, output!);
      return true;
    }
  },
);

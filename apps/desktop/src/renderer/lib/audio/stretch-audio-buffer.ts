import { renderBufferInWorker } from "./render-buffer-in-worker";
import type { StretchInput } from "./stretch-samples";

/**
 * Render `buffer` at `rate` (2 is twice as fast), moving its pitch only by `semitones`.
 * Rendering ahead lets playback and export start the result like any other
 * audio, so stretched clips are sample-accurate and sound the same in both.
 */
export function stretchAudioBuffer(
  buffer: AudioBuffer,
  rate: number,
  semitones: number,
): Promise<AudioBuffer> {
  return renderBufferInWorker<StretchInput>(
    buffer,
    new Worker(new URL("./stretch-samples.worker.ts", import.meta.url), {
      type: "module",
    }),
    { rate, semitones },
  );
}

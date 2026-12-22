import { encodeWavFromChannels } from "@/lib/audio/encode-wav";
import { runWorker } from "./run-worker";
import {
  spliceEditedRange,
  type SpliceEditedRangeInput,
} from "./splice-edited-range";

export function spliceEditedRangeToWav(
  input: SpliceEditedRangeInput,
): Uint8Array {
  const channelData = spliceEditedRange(input);
  return encodeWavFromChannels({
    sampleRate: input.sampleRate,
    numberOfChannels: channelData.length,
    channelData,
  });
}

/**
 * Splicing a song takes long enough to stall playback, so it runs in a worker.
 * Hands the sample buffers over: the caller cannot use them afterwards.
 */
export function spliceEditedRangeToWavInWorker(
  input: SpliceEditedRangeInput,
): Promise<Uint8Array> {
  return runWorker(
    new Worker(new URL("./splice-inpaint.worker.ts", import.meta.url), {
      type: "module",
    }),
    input,
    [...input.original, ...input.edited].map(
      (channel) => channel.buffer as ArrayBuffer,
    ),
  );
}

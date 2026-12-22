import { encodeWavFromChannels } from "@/lib/audio/encode-wav";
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
  const worker = new Worker(
    new URL("./splice-inpaint.worker.ts", import.meta.url),
    { type: "module" },
  );
  return new Promise<Uint8Array>((resolve, reject) => {
    worker.onmessage = (event: MessageEvent<Uint8Array>) => resolve(event.data);
    worker.onerror = (event) =>
      reject(new Error(event.message.replace(/^Uncaught \w*Error: /, "")));
    worker.postMessage(
      input,
      [...input.original, ...input.edited].map(
        (channel) => channel.buffer as ArrayBuffer,
      ),
    );
  }).finally(() => worker.terminate());
}

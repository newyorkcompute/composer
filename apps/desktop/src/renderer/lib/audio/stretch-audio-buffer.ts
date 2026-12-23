import { runWorker } from "@/lib/music/run-worker";
import type { StretchInput } from "./stretch-samples";

/**
 * Render `buffer` at `rate` (2 is twice as fast), moving its pitch only by `semitones`.
 * Rendering ahead lets playback and export start the result like any other
 * audio, so stretched clips are sample-accurate and sound the same in both.
 */
export async function stretchAudioBuffer(
  buffer: AudioBuffer,
  rate: number,
  semitones: number,
): Promise<AudioBuffer> {
  const { numberOfChannels, sampleRate } = buffer;
  const input: StretchInput = {
    channels: Array.from({ length: numberOfChannels }, (_, channel) =>
      buffer.getChannelData(channel).slice(),
    ),
    sampleRate,
    rate,
    semitones,
  };
  const channels = await runWorker<StretchInput, Float32Array<ArrayBuffer>[]>(
    new Worker(new URL("./stretch-samples.worker.ts", import.meta.url), {
      type: "module",
    }),
    input,
    input.channels.map((samples) => samples.buffer as ArrayBuffer),
  );
  const stretched = new AudioBuffer({
    numberOfChannels,
    length: channels[0]!.length,
    sampleRate,
  });
  channels.forEach((samples, channel) => stretched.copyToChannel(samples, channel));
  return stretched;
}

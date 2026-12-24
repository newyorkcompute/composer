import { runWorker } from "@/lib/music/run-worker";

export interface SamplesInput {
  channels: Float32Array[];
  sampleRate: number;
}

/** Hand a copy of `buffer` to a worker that answers with the samples of a new one. */
export async function renderBufferInWorker<Input extends SamplesInput>(
  buffer: AudioBuffer,
  worker: Worker,
  settings: Omit<Input, keyof SamplesInput>,
): Promise<AudioBuffer> {
  const { numberOfChannels, sampleRate } = buffer;
  const channels = Array.from({ length: numberOfChannels }, (_, channel) =>
    buffer.getChannelData(channel).slice(),
  );
  const rendered = await runWorker<
    SamplesInput & typeof settings,
    Float32Array<ArrayBuffer>[]
  >(
    worker,
    { ...settings, channels, sampleRate },
    channels.map((samples) => samples.buffer),
  );
  const result = new AudioBuffer({
    numberOfChannels,
    length: rendered[0]!.length,
    sampleRate,
  });
  rendered.forEach((samples, channel) => result.copyToChannel(samples, channel));
  return result;
}

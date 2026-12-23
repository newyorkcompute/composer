/** Silence around the audio; without it the stretcher swallows a hit on the first beat. */
const PADDING_SECONDS = 0.25;

/** With the library's own settings, bass notes land up to half a semitone off. */
const REPITCH_BLOCKS = { blockMs: 160, intervalMs: 32 };

/** What an audio worklet always renders at once. */
const BLOCK_LENGTH = 128;

export interface StretchInput {
  channels: Float32Array[];
  sampleRate: number;
  /** 2 is twice as fast. */
  rate: number;
  semitones: number;
}

interface StretchProcessor {
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
}

type StretchProcessorClass = new (options: {
  numberOfOutputs: number;
  outputChannelCount: number[];
}) => StretchProcessor;

/** The part of an audio worklet's port that the stretcher uses. */
interface ProcessorPort {
  onmessage: ((event: { data: unknown[] }) => void) | null;
  postMessage: (data: unknown[]) => void;
}

/**
 * Change the speed of audio, and its pitch only by `semitones`.
 *
 * The library only comes as an audio worklet. A page never gets back the memory of
 * a worklet's WebAssembly, and renders hang once about 125 have run. So this gives
 * the library what it expects of a worklet, to run it in a worker that is shut down
 * after each render. It leaves globals behind, so it needs a worker of its own.
 */
export async function stretchSamples({
  channels,
  sampleRate,
  rate,
  semitones,
}: StretchInput): Promise<Float32Array<ArrayBuffer>[]> {
  const Processor = await loadProcessor(sampleRate);
  const port = createPort();
  Processor.prototype.port = port;
  const processor = new Processor({
    numberOfOutputs: 1,
    outputChannelCount: [channels.length],
  });
  await port.ready;

  const paddingLength = Math.round(PADDING_SECONDS * sampleRate);
  const sourcePaddingLength = Math.round(paddingLength * rate);
  const send = (method: string, argument: unknown) =>
    port.onmessage?.({ data: [0, method, argument] });
  if (semitones !== 0) send("configure", REPITCH_BLOCKS);
  send(
    "addBuffers",
    channels.map((samples) => {
      const padded = new Float32Array(samples.length + 2 * sourcePaddingLength);
      padded.set(samples, sourcePaddingLength);
      return padded;
    }),
  );
  send("schedule", { output: 0, active: true, input: 0, rate, semitones });

  const length = Math.max(1, Math.round(channels[0]!.length / rate));
  const blockCount = Math.ceil((paddingLength + length) / BLOCK_LENGTH);
  const rendered = channels.map(
    () => new Float32Array(blockCount * BLOCK_LENGTH),
  );
  for (let block = 0; block < blockCount; block += 1) {
    const start = block * BLOCK_LENGTH;
    Object.assign(globalThis, { currentTime: start / sampleRate });
    processor.process(
      [[]],
      [rendered.map((samples) => samples.subarray(start, start + BLOCK_LENGTH))],
    );
  }
  return rendered.map((samples) =>
    samples.slice(paddingLength, paddingLength + length),
  );
}

async function loadProcessor(sampleRate: number) {
  let Processor: StretchProcessorClass | undefined;
  Object.assign(globalThis, {
    sampleRate,
    currentTime: 0,
    AudioWorkletProcessor: class {},
    registerProcessor: (_: string, registered: StretchProcessorClass) => {
      Processor = registered;
    },
  });
  // Only now, because it looks for the worklet globals as it loads.
  await import("signalsmith-stretch");
  if (!Processor) throw new Error("The audio stretcher could not be loaded.");
  return Processor;
}

function createPort(): ProcessorPort & { ready: Promise<void> } {
  let markReady: () => void;
  const ready = new Promise<void>((resolve) => {
    markReady = resolve;
  });
  return {
    ready,
    onmessage: null,
    postMessage: ([name]) => {
      if (name === "ready") markReady();
    },
  };
}

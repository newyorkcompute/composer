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
  /** How far ahead of the audio it returns the library works. */
  outputLatencySeconds: number;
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

/** From `output` on, the audio plays from `input` at `rate`. All but the rate in seconds. */
export interface StretchStep {
  output: number;
  input: number;
  rate: number;
}

/** Change the speed of audio, and its pitch only by `semitones`. */
export function stretchSamples({
  channels,
  sampleRate,
  rate,
  semitones,
}: StretchInput): Promise<Float32Array<ArrayBuffer>[]> {
  return renderStretch({
    channels,
    sampleRate,
    semitones,
    steps: [{ output: 0, input: 0, rate }],
    length: Math.max(1, Math.round(channels[0]!.length / rate)),
  });
}

/**
 * Render `length` samples of audio that changes speed at each of `steps`.
 *
 * The library only comes as an audio worklet. A page never gets back the memory of
 * a worklet's WebAssembly, and renders hang once about 125 have run. So this gives
 * the library what it expects of a worklet, to run it in a worker that is shut down
 * after each render. It leaves globals behind, so it needs a worker of its own.
 */
export async function renderStretch({
  channels,
  sampleRate,
  semitones,
  steps,
  length,
}: Omit<StretchInput, "rate"> & {
  steps: readonly StretchStep[];
  length: number;
}): Promise<Float32Array<ArrayBuffer>[]> {
  const Processor = await loadProcessor(sampleRate);
  const port = createPort();
  Processor.prototype.port = port;
  const processor = new Processor({
    numberOfOutputs: 1,
    outputChannelCount: [channels.length],
  });
  await port.ready;

  const send = (method: string, argument: unknown) =>
    port.onmessage?.({ data: [0, method, argument] });
  if (semitones !== 0) send("configure", REPITCH_BLOCKS);
  const paddingLength = Math.round(PADDING_SECONDS * sampleRate);
  const firstRate = steps[0]!.rate;
  const sourcePaddingLength = Math.round(paddingLength * firstRate);
  send(
    "addBuffers",
    channels.map((samples) => {
      const padded = new Float32Array(samples.length + 2 * sourcePaddingLength);
      padded.set(samples, sourcePaddingLength);
      return padded;
    }),
  );
  const [first, ...later] = steps.map(({ output, input, rate }) => ({
    output: output + PADDING_SECONDS,
    input: input + sourcePaddingLength / sampleRate,
    rate,
  }));
  send("schedule", {
    ...first,
    output: 0,
    input: first!.input - sourcePaddingLength / sampleRate,
    active: true,
    semitones,
  });

  const blockCount = Math.ceil((paddingLength + length) / BLOCK_LENGTH);
  const rendered = channels.map(
    () => new Float32Array(blockCount * BLOCK_LENGTH),
  );
  let nextStep = 0;
  for (let block = 0; block < blockCount; block += 1) {
    const start = block * BLOCK_LENGTH;
    const currentTime = start / sampleRate;
    Object.assign(globalThis, { currentTime });
    // The library starts a step as soon as it hears of it, so each waits its turn.
    while (
      nextStep < later.length &&
      later[nextStep]!.output <= currentTime + processor.outputLatencySeconds
    ) {
      send("schedule", { ...later[nextStep], active: true, semitones });
      nextStep += 1;
    }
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

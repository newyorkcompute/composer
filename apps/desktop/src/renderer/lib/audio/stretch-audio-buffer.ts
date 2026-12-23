import SignalsmithStretch from "signalsmith-stretch";
import stretchWorkletUrl from "signalsmith-stretch?url";

// The library defaults to a blob: worklet, which the app's CSP blocks.
SignalsmithStretch.moduleUrl = stretchWorkletUrl;

/** Silence around the audio; without it the stretcher swallows a hit on the first beat. */
const PADDING_SECONDS = 0.25;

/** With the library's own settings, bass notes land up to half a semitone off. */
const REPITCH_BLOCKS = { blockMs: 160, intervalMs: 32 };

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
  const length = Math.max(1, Math.round(buffer.length / rate));
  const paddingLength = Math.round(PADDING_SECONDS * sampleRate);
  const sourcePaddingLength = Math.round(paddingLength * rate);
  const context = new OfflineAudioContext(
    numberOfChannels,
    length + 2 * paddingLength,
    sampleRate,
  );
  const node = await SignalsmithStretch(context, {
    numberOfInputs: 0,
    numberOfOutputs: 1,
    outputChannelCount: [numberOfChannels],
  });
  if (semitones !== 0) await node.configure(REPITCH_BLOCKS);
  await node.addBuffers(
    Array.from({ length: numberOfChannels }, (_, channel) => {
      const padded = new Float32Array(buffer.length + 2 * sourcePaddingLength);
      padded.set(buffer.getChannelData(channel), sourcePaddingLength);
      return padded;
    }),
  );
  await node.schedule({ output: 0, active: true, input: 0, rate, semitones });
  node.connect(context.destination);
  const rendered = await context.startRendering();

  const stretched = context.createBuffer(numberOfChannels, length, sampleRate);
  for (let channel = 0; channel < numberOfChannels; channel += 1) {
    stretched.copyToChannel(
      rendered.getChannelData(channel).subarray(paddingLength),
      channel,
    );
  }
  return stretched;
}

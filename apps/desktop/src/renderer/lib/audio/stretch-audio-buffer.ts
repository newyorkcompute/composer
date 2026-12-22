import SignalsmithStretch from "signalsmith-stretch";
import stretchWorkletUrl from "signalsmith-stretch?url";

// The library defaults to a blob: worklet, which the app's CSP blocks.
SignalsmithStretch.moduleUrl = stretchWorkletUrl;

/**
 * Render `buffer` at `rate` (2 is twice as fast) without changing its pitch.
 * Rendering ahead lets playback and export start the result like any other
 * audio, so stretched clips are sample-accurate and sound the same in both.
 */
export async function stretchAudioBuffer(
  buffer: AudioBuffer,
  rate: number,
): Promise<AudioBuffer> {
  const { numberOfChannels, sampleRate } = buffer;
  const context = new OfflineAudioContext(
    numberOfChannels,
    Math.max(1, Math.round(buffer.length / rate)),
    sampleRate,
  );
  const node = await SignalsmithStretch(context, {
    numberOfInputs: 0,
    numberOfOutputs: 1,
    outputChannelCount: [numberOfChannels],
  });
  await node.addBuffers(
    Array.from({ length: numberOfChannels }, (_, channel) =>
      buffer.getChannelData(channel).slice(),
    ),
  );
  await node.schedule({ output: 0, active: true, input: 0, rate });
  node.connect(context.destination);
  return context.startRendering();
}

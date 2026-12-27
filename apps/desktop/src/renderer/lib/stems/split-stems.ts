import {
  addFromSpectrum,
  SEGMENT_SAMPLES,
  SPECTRUM_BINS,
  SPECTRUM_FRAMES,
  toSpectrum,
} from "./stem-spectrogram";

/** The only rate that the model knows. */
export const STEM_SAMPLE_RATE = 44_100;

/** In the order in which the model returns them. */
export const MODEL_STEMS = ["Drums", "Bass", "Other", "Vocals"] as const;

/** Segments overlap by a quarter, and fade into each other there. */
const SEGMENT_STEP = Math.floor(SEGMENT_SAMPLES * 0.75);
const SPECTRUM_SIZE = 4 * SPECTRUM_BINS * SPECTRUM_FRAMES;

/** Each stem as part of a spectrum and part of a waveform, which add up. */
export interface ModelOutput {
  spectrum: Float32Array;
  waveform: Float32Array;
}

export type RunStemModel = (input: {
  /** Left, then right. */
  waveform: Float32Array;
  spectrum: Float32Array;
}) => Promise<ModelOutput>;

export type StereoAudio = readonly [left: Float32Array, right: Float32Array];

/** The level that the model expects is the whole song's, not each segment's. */
function measureLevel([left, right]: StereoAudio): { mean: number; deviation: number } {
  let sum = 0;
  let squares = 0;
  for (let index = 0; index < left.length; index += 1) {
    const middle = (left[index]! + right[index]!) / 2;
    sum += middle;
    squares += middle * middle;
  }
  const mean = sum / left.length;
  return { mean, deviation: Math.sqrt(Math.max(0, squares / left.length - mean * mean)) };
}

/** Rises to the middle of a segment and falls after it, never quite to 0. */
function segmentWeight(index: number): number {
  return Math.min(index + 1, SEGMENT_SAMPLES - index);
}

/**
 * Splits a song into the model's four stems, one stretch of it after the other. `onAudio` gets
 * each finished stretch, so that the whole song never has to be held four more times.
 */
export async function splitStems(
  mix: StereoAudio,
  runModel: RunStemModel,
  onAudio: (stretch: { start: number; stems: readonly StereoAudio[] }) => void,
): Promise<void> {
  const length = mix[0].length;
  const { mean, deviation } = measureLevel(mix);
  // Silence, or the same sound on both sides with one turned upside down.
  const scale = deviation > 1e-6 ? deviation : 1;
  // Meta's code gives every stem the whole offset, so its stems add up to four of them.
  const stemMean = mean / MODEL_STEMS.length;

  /** What the segment before left for the start of the next. */
  let tail: StereoAudio[] = [];
  let tailWeight = new Float32Array(0);

  for (let start = 0; start < length; start += SEGMENT_STEP) {
    const samples = Math.min(SEGMENT_SAMPLES, length - start);
    // A short last segment sits in the middle, with the song before it and silence after it.
    const lead = Math.floor((SEGMENT_SAMPLES - samples) / 2);
    const [left, right] = mix.map((channel) => {
      const input = new Float32Array(SEGMENT_SAMPLES);
      const from = Math.max(0, start - lead);
      input.set(channel.subarray(from, start - lead + SEGMENT_SAMPLES), from - (start - lead));
      for (let index = 0; index < input.length; index += 1) {
        const position = start - lead + index;
        if (position >= 0 && position < length) input[index] = (input[index]! - mean) / scale;
      }
      return input;
    }) as [Float32Array, Float32Array];
    const waveform = new Float32Array(2 * SEGMENT_SAMPLES);
    waveform.set(left);
    waveform.set(right, SEGMENT_SAMPLES);
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- each stretch fades into the next
    const output = await runModel({ waveform, spectrum: toSpectrum(left, right) });

    const isLast = start + SEGMENT_STEP >= length;
    const finished = isLast ? samples : SEGMENT_STEP;
    const weight = Float32Array.from({ length: samples }, (_, index) => segmentWeight(index));
    for (let index = 0; index < Math.min(tailWeight.length, samples); index += 1) {
      weight[index] = weight[index]! + tailWeight[index]!;
    }

    const stems = MODEL_STEMS.map((_, stem) => {
      const channels = [0, 1].map((channel) => {
        const from = (stem * 2 + channel) * SEGMENT_SAMPLES;
        return output.waveform.slice(from, from + SEGMENT_SAMPLES);
      }) as [Float32Array, Float32Array];
      addFromSpectrum(
        output.spectrum.subarray(stem * SPECTRUM_SIZE, (stem + 1) * SPECTRUM_SIZE),
        ...channels,
      );
      return channels.map((channel, side) => {
        const before = tail[stem]?.[side];
        const audio = new Float32Array(samples);
        for (let index = 0; index < samples; index += 1) {
          const sample = channel[lead + index]! * scale + stemMean;
          audio[index] = sample * segmentWeight(index) + (before?.[index] ?? 0);
        }
        return audio;
      }) as [Float32Array, Float32Array];
    });

    onAudio({
      start,
      stems: stems.map(
        (channels) =>
          channels.map((audio) =>
            audio.subarray(0, finished).map((sample, index) => sample / weight[index]!),
          ) as [Float32Array, Float32Array],
      ),
    });
    if (isLast) return;
    tail = stems.map(
      (channels) => channels.map((audio) => audio.slice(finished)) as [Float32Array, Float32Array],
    );
    tailWeight = weight.slice(finished);
  }
}

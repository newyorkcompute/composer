import { describe, expect, it } from "vitest";
import { MODEL_STEMS, splitStems, type RunStemModel, type StereoAudio } from "./split-stems";
import {
  addFromSpectrum,
  SEGMENT_SAMPLES,
  SPECTRUM_BINS,
  SPECTRUM_FRAMES,
  toSpectrum,
} from "./stem-spectrogram";

const SPECTRUM_SIZE = 4 * SPECTRUM_BINS * SPECTRUM_FRAMES;

function tone(length: number, step: number): Float32Array {
  return Float32Array.from({ length }, (_, index) => 0.1 + 0.4 * Math.sin(index * step));
}

/** Without the edges, where the model's spectrum leaves out a little of the sound. */
function largestDifference(actual: Float32Array, expected: Float32Array, edge = 2_048): number {
  let largest = 0;
  for (let index = edge; index < actual.length - edge; index += 1) {
    largest = Math.max(largest, Math.abs(actual[index]! - expected[index]!));
  }
  return largest;
}

async function split(mix: StereoAudio, runModel: RunStemModel) {
  const stems = MODEL_STEMS.map(() => mix.map(({ length }) => new Float32Array(length)));
  const starts: number[] = [];
  await splitStems(mix, runModel, (stretch) => {
    starts.push(stretch.start);
    stretch.stems.forEach((channels, stem) =>
      channels.forEach((audio, side) => stems[stem]![side]!.set(audio, stretch.start)),
    );
  });
  return { stems, starts };
}

describe("stem spectrogram", () => {
  it("gives back the sound it was made from", () => {
    const left = tone(SEGMENT_SAMPLES, 0.05);
    const right = tone(SEGMENT_SAMPLES, 0.21);
    const back = [new Float32Array(SEGMENT_SAMPLES), new Float32Array(SEGMENT_SAMPLES)] as const;
    addFromSpectrum(toSpectrum(left, right), ...back);
    expect(largestDifference(back[0], left)).toBeLessThan(1e-3);
    expect(largestDifference(back[1], right)).toBeLessThan(1e-3);
  });
});

describe("splitStems", () => {
  /** Puts the mix in Bass as a waveform and in Vocals as a spectrum. */
  const copyMix: RunStemModel = async ({ waveform, spectrum }) => {
    const output = {
      waveform: new Float32Array(4 * waveform.length),
      spectrum: new Float32Array(4 * SPECTRUM_SIZE),
    };
    output.waveform.set(waveform, waveform.length);
    output.spectrum.set(spectrum, 3 * SPECTRUM_SIZE);
    return output;
  };

  it("joins the stretches of a song without a seam", async () => {
    const length = Math.floor(SEGMENT_SAMPLES * 1.9);
    const mix = [tone(length, 0.05), tone(length, 0.21)] as const;
    const { stems, starts } = await split(mix, copyMix);
    expect(starts).toEqual([0, 257_985, 515_970]);
    for (const stem of [1, 3]) {
      expect(largestDifference(stems[stem]![0]!, mix[0])).toBeLessThan(1e-3);
      expect(largestDifference(stems[stem]![1]!, mix[1])).toBeLessThan(1e-3);
    }
  });

  it("splits a clip shorter than one stretch, and silence", async () => {
    const short = [tone(1_000, 0.05), tone(1_000, 0.05)] as const;
    expect(largestDifference((await split(short, copyMix)).stems[1]![0]!, short[0], 0)).toBeLessThan(1e-3);
    const silence = [new Float32Array(1_000), new Float32Array(1_000)] as const;
    expect((await split(silence, copyMix)).stems[3]![0]).toEqual(silence[0]);
  });
});

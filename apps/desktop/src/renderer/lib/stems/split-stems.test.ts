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

// Each stretch is 8 seconds of sound, which takes CI a while with coverage on.
describe("splitStems", { timeout: 30_000 }, () => {
  /** Puts half the mix in Bass as a waveform and the other half in Vocals as a spectrum. */
  const halveMix: RunStemModel = async ({ waveform, spectrum }) => {
    const output = {
      waveform: new Float32Array(4 * waveform.length),
      spectrum: new Float32Array(4 * SPECTRUM_SIZE),
    };
    output.waveform.set(
      waveform.map((sample) => sample / 2),
      waveform.length,
    );
    output.spectrum.set(
      spectrum.map((value) => value / 2),
      3 * SPECTRUM_SIZE,
    );
    return output;
  };
  const addUp = (stems: Float32Array[][], side: number) =>
    stems[0]![side]!.map((_, index) => stems.reduce((sum, stem) => sum + stem[side]![index]!, 0));

  it("joins the stretches without a seam, into stems that add up to the song", async () => {
    const length = Math.floor(SEGMENT_SAMPLES * 1.9);
    const mix = [tone(length, 0.05), tone(length, 0.21)] as const;
    const { stems, starts } = await split(mix, halveMix);
    expect(starts).toEqual([0, 257_985, 515_970]);
    for (const side of [0, 1] as const) {
      expect(largestDifference(addUp(stems, side), mix[side])).toBeLessThan(1e-3);
      expect(largestDifference(stems[1]![side]!, stems[3]![side]!)).toBeLessThan(1e-3);
    }
  });

  it("splits a clip shorter than one stretch, and silence", async () => {
    const short = [tone(1_000, 0.05), tone(1_000, 0.05)] as const;
    const { stems } = await split(short, halveMix);
    expect(largestDifference(addUp(stems, 0), short[0], 0)).toBeLessThan(1e-3);
    const silence = [new Float32Array(1_000), new Float32Array(1_000)] as const;
    expect((await split(silence, halveMix)).stems[3]![0]).toEqual(silence[0]);
  });
});

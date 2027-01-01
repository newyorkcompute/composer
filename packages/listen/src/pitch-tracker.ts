import model from "./swift-f0/model.json";
import { computeMagnitudeSpectrum } from "./audio-spectrum";
import {
  clearGrids,
  createGrid,
  decodeFloats,
  gridValues,
  PITCH_STEPS,
  rowStart,
  runPitchNetwork,
  type Grid,
} from "./pitch-network";
import { PITCH_FRAME_SAMPLES as HOP, type PitchTrack } from "./pitch-track";

/** Long audio is read in pieces, which would otherwise need gigabytes. */
const PIECE_FRAMES = 500;
/** How far around a frame the model looks. */
const CONTEXT_FRAMES = 11;

/** The pitch steps are this far apart, starting at F#1, about 47 Hz. */
const LOWEST_HZ = 46.875;
const HIGHEST_HZ = 2093.75;
const LOWEST_PITCH = 69 + 12 * Math.log2(LOWEST_HZ / 440);
const SEMITONES_PER_STEP = (12 * Math.log2(HIGHEST_HZ / LOWEST_HZ)) / (PITCH_STEPS - 1);

/** Digital silence is unlike anything the model has heard, and it finds pitches in it. */
const SILENCE_PEAK = 1e-3;
const LOG_FLOOR = 1e-8;
const LOUDNESS_FLOOR = 1e-7;

const FILTER_BANKS = model.filterBanks.map(({ frameSize, bands, weights }) => ({
  frameSize,
  bands: bands as [firstBin: number, binCount: number][],
  weights: decodeFloats(weights),
  window: Float32Array.from(
    { length: frameSize },
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / frameSize),
  ),
}));
const BANDS = FILTER_BANKS[0]!.bands.length;

/**
 * Follow the pitch of one voice or instrument, from audio at `PITCH_SAMPLE_RATE`.
 * This runs the SwiftF0 model, credited in `swift-f0`. It is small enough that one
 * function in WebAssembly beats shipping a general runtime a hundred times its size.
 */
export function trackPitch(samples: Float32Array, pieceFrames = PIECE_FRAMES): PitchTrack {
  const frameCount = Math.floor(samples.length / HOP);
  const track: PitchTrack = {
    pitches: new Float32Array(frameCount),
    confidences: new Float32Array(frameCount),
    loudnessDb: loudness(samples, frameCount),
  };
  for (let start = 0; start < frameCount; start += pieceFrames) {
    const end = Math.min(frameCount, start + pieceFrames);
    const from = Math.max(0, start - CONTEXT_FRAMES);
    const to = Math.min(frameCount, end + CONTEXT_FRAMES);
    clearGrids();
    const { salience, confidence } = runPitchNetwork(
      logSpectrograms(samples, from, to - from),
    );
    for (let frame = start; frame < end; frame += 1) {
      track.pitches[frame] = strongestPitch(salience, frame - from);
      track.confidences[frame] = isSilent(samples, frame) ? 0 : confidence[frame - from]!;
    }
  }
  return track;
}

/** One channel for each window length, centered on the same moments. */
function logSpectrograms(samples: Float32Array, firstFrame: number, frames: number): Grid {
  const grid = createGrid(FILTER_BANKS.length, BANDS, frames);
  const values = gridValues();
  FILTER_BANKS.forEach(({ frameSize, bands, weights, window }, channel) => {
    const windowed = new Float32Array(frameSize);
    for (let frame = 0; frame < frames; frame += 1) {
      const start = (firstFrame + frame) * HOP - frameSize / 2;
      for (let i = 0; i < frameSize; i += 1) {
        windowed[i] = (samples[start + i] ?? 0) * window[i]!;
      }
      const magnitudes = computeMagnitudeSpectrum(windowed, false);
      let weight = 0;
      bands.forEach(([firstBin, binCount], band) => {
        let sum = 0;
        for (let bin = firstBin; bin < firstBin + binCount; bin += 1) {
          sum += (magnitudes[bin] ?? 0) * weights[weight++]!;
        }
        values[rowStart(grid, channel, band) + frame] = Math.log(sum + LOG_FLOOR);
      });
    }
  });
  return grid;
}

/** The strongest step, moved toward its neighbors by how strong they are. */
function strongestPitch(salience: Grid, frame: number): number {
  const at = (step: number) => gridValues()[rowStart(salience, 0, step) + frame]!;
  let best = 0;
  for (let step = 1; step < PITCH_STEPS; step += 1) {
    if (at(step) > at(best)) best = step;
  }
  let total = 0;
  let weighted = 0;
  for (
    let step = Math.max(0, best - 1);
    step <= Math.min(PITCH_STEPS - 1, best + 1);
    step += 1
  ) {
    const weight = Math.exp(at(step) - at(best));
    total += weight;
    weighted += weight * step;
  }
  return LOWEST_PITCH + (weighted / total) * SEMITONES_PER_STEP;
}

function isSilent(samples: Float32Array, frame: number): boolean {
  return samples
    .subarray(frame * HOP, (frame + 1) * HOP)
    .every((sample) => Math.abs(sample) < SILENCE_PEAK);
}

/** Level of the two hops around each frame's center. */
function loudness(samples: Float32Array, frameCount: number): Float32Array {
  let previous = 0;
  return Float32Array.from({ length: frameCount }, (_, frame) => {
    const power = samples
      .subarray(frame * HOP, (frame + 1) * HOP)
      .reduce((sum, sample) => sum + sample * sample, 0);
    const rms = Math.sqrt((previous + power) / (2 * HOP));
    previous = power;
    return 20 * Math.log10(Math.max(rms, LOUDNESS_FLOOR));
  });
}

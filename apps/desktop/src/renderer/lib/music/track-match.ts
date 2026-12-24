/** Finds how late Lyria's re-creation of a recording runs. */

export const MAX_LAG_SECONDS = 0.2;
const COARSE_STEP = 8;
const MIN_MATCH_CORRELATION = 0.2;
/** Offsets this close to the best one belong to the same peak. */
const PEAK_WIDTH_SECONDS = 0.008;
/** A runner-up this strong means the best offset could be a coincidence. */
const MAX_RUNNER_UP_RATIO = 0.7;

/** Lyria's versions differ a little in level. More than this is a wrong match. */
const MAX_LEVEL_CORRECTION = 10 ** (4 / 20);

export function clampLevelMatch(gain: number): number {
  return Math.min(MAX_LEVEL_CORRECTION, Math.max(1 / MAX_LEVEL_CORRECTION, gain));
}

export type SampleWindow = { start: number; end: number };

export interface TrackMatch {
  /** Samples by which `copy` runs late. */
  lag: number;
  /** Gain that brings `copy` to the level of `original`. */
  gain: number;
  /** False when another offset fits almost as well. */
  certain: boolean;
  /** How alike the two are, up to 1. */
  correlation: number;
}

/** Which offsets to try. */
export interface LagSearch {
  centerSamples: number;
  radiusSeconds: number;
}

const NEAR_THE_SAME_TIME: LagSearch = {
  centerSamples: 0,
  radiusSeconds: MAX_LAG_SECONDS,
};

type LagScore = { lag: number; gain: number; correlation: number };

export function mixToMono(channels: readonly Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0]!;
  const mono = new Float32Array(channels[0]!.length);
  for (const channel of channels) {
    for (let index = 0; index < mono.length; index += 1) {
      mono[index]! += channel[index]! / channels.length;
    }
  }
  return mono;
}

function decimate(samples: Float32Array, step: number): Float32Array {
  const result = new Float32Array(Math.floor(samples.length / step));
  for (let index = 0; index < result.length; index += 1) {
    let sum = 0;
    for (let offset = 0; offset < step; offset += 1) {
      sum += samples[index * step + offset]!;
    }
    result[index] = sum / step;
  }
  return result;
}

function scoreLags(
  original: Float32Array,
  copy: Float32Array,
  windows: readonly SampleWindow[],
  minLag: number,
  maxLag: number,
): LagScore[] {
  const scores: LagScore[] = [];
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let cross = 0;
    let originalEnergy = 0;
    let copyEnergy = 0;
    for (const window of windows) {
      const from = Math.max(window.start, -lag);
      const to = Math.min(window.end, original.length, copy.length - lag);
      for (let index = from; index < to; index += 1) {
        const a = original[index]!;
        const b = copy[index + lag]!;
        cross += a * b;
        originalEnergy += a * a;
        copyEnergy += b * b;
      }
    }
    const energy = Math.sqrt(originalEnergy * copyEnergy);
    scores.push({
      lag,
      gain: copyEnergy > 0 ? Math.sqrt(originalEnergy / copyEnergy) : 1,
      correlation: energy > 0 ? cross / energy : 0,
    });
  }
  return scores;
}

function strongest(scores: readonly LagScore[]): LagScore | undefined {
  let best: LagScore | undefined;
  for (const score of scores) {
    if (!best || score.correlation > best.correlation) best = score;
  }
  return best;
}

/** Compares two mono tracks inside `windows`, or returns null without a match. */
export function matchTracks(
  original: Float32Array,
  copy: Float32Array,
  windows: readonly SampleWindow[],
  sampleRate: number,
  search = NEAR_THE_SAME_TIME,
): TrackMatch | null {
  const maxLag = Math.round((search.radiusSeconds * sampleRate) / COARSE_STEP);
  const coarseCenter = Math.round(search.centerSamples / COARSE_STEP);
  const coarse = scoreLags(
    decimate(original, COARSE_STEP),
    decimate(copy, COARSE_STEP),
    windows.map((window) => ({
      start: Math.floor(window.start / COARSE_STEP),
      end: Math.floor(window.end / COARSE_STEP),
    })),
    coarseCenter - maxLag,
    coarseCenter + maxLag,
  );
  const best = strongest(coarse);
  if (!best || best.correlation < MIN_MATCH_CORRELATION) return null;

  const peakWidth = (PEAK_WIDTH_SECONDS * sampleRate) / COARSE_STEP;
  const runnerUp = strongest(
    coarse.filter((score) => Math.abs(score.lag - best.lag) > peakWidth),
  );
  const center = best.lag * COARSE_STEP;
  const fine = strongest(
    scoreLags(
      original,
      copy,
      windows,
      center - COARSE_STEP,
      center + COARSE_STEP,
    ),
  )!;
  return {
    lag: fine.lag,
    gain: fine.gain,
    correlation: fine.correlation,
    certain:
      !runnerUp ||
      runnerUp.correlation < best.correlation * MAX_RUNNER_UP_RATIO,
  };
}

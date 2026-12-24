import type { SampleWindow } from "./track-match";

const HOP_SECONDS = 0.01;
/** How far below its usual level music has stopped, and has clearly begun. */
const STOPPED = 10 ** (-30 / 20);
const BEGUN = 10 ** (-20 / 20);

/** The usual level of the music inside `window`. */
export function musicLevel(samples: Float32Array, { start, end }: SampleWindow): number {
  let sum = 0;
  for (let index = start; index < end; index += 1) sum += samples[index]! ** 2;
  return Math.sqrt(sum / Math.max(1, end - start));
}

/** Where the music inside `window` stops, which can be before the window ends. */
export function findMusicEnd(
  samples: Float32Array,
  window: SampleWindow,
  usualLevel: number,
  sampleRate: number,
): number {
  const hop = Math.round(HOP_SECONDS * sampleRate);
  let end = window.end;
  while (
    end - hop >= window.start &&
    musicLevel(samples, { start: end - hop, end }) < usualLevel * STOPPED
  ) {
    end -= hop;
  }
  return end;
}

/** Where music begins at or after `from`, or null if there is none. */
export function findMusicStart(
  samples: Float32Array,
  from: number,
  usualLevel: number,
  sampleRate: number,
): number | null {
  const hop = Math.round(HOP_SECONDS * sampleRate);
  for (let start = Math.max(0, from); start + hop <= samples.length; start += hop) {
    if (musicLevel(samples, { start, end: start + hop }) >= usualLevel * BEGUN) return start;
  }
  return null;
}

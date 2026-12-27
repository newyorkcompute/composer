import { peakLevel } from "./loudness";

/** 40 dB below the peak. What is quieter at the start is noise or a reverb's onset. */
const MIN_RELATIVE_LEVEL = 0.01;

/** Where the sound begins after any silence, in seconds, or null if there is none. */
export function findSoundStart(mono: Float32Array, sampleRate: number): number | null {
  const peak = peakLevel([mono]);
  if (peak === 0) return null;
  const threshold = peak * MIN_RELATIVE_LEVEL;
  return mono.findIndex((sample) => Math.abs(sample) >= threshold) / sampleRate;
}

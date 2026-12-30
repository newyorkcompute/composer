import { computeMagnitudeSpectrum } from "@composer/listen/audio-spectrum";

const FRAME = 4096;
/** Sub-bass from here up to the lowest band counts as part of it. */
const LOWEST_AUDIBLE_HZ = 20;
const LOWEST_HZ = 40;
const BANDS_PER_OCTAVE = 3;
export const BAND_COUNT = 27;
/** What is this much quieter than the loudest part doesn't count. */
const DEPTH_DB = 60;
const SILENCE_DB = -100;
/** A change that is smaller, on average, is hard to hear. */
const LEAST_CHANGE_DB = 0.5;

/** What can be told about a sound without hearing it. */
export interface HeardSound {
  /** Null for silence. */
  loudnessDb: number | null;
  /** Where the middle of its spectrum is. Null for silence. */
  brightnessHz: number | null;
  /** How loud each third of an octave is, from moment to moment, in the middle and at the sides. */
  bands: Float32Array;
}

const bandsUpTo = (hz: number) => BANDS_PER_OCTAVE * Math.log2(hz / LOWEST_HZ);
/** Which band a frequency is in. Too low (negative) or too high for all of them is possible. */
const bandAt = (hz: number) => Math.floor(bandsUpTo(hz));
/** The band that starts closest to a frequency. */
export const bandFrom = (hz: number) => Math.round(bandsUpTo(hz));

const toDb = (power: number) => 10 * Math.log10(Math.max(power, 1e-20));

export function hearSound(
  [left, right]: readonly [Float32Array, Float32Array],
  sampleRate: number,
): HeardSound {
  const frameCount = Math.ceil(left.length / FRAME);
  const bands = new Float32Array(frameCount * 2 * BAND_COUNT);
  const hzPerBin = sampleRate / FRAME;
  let total = 0;
  let weighted = 0;
  let energy = 0;
  for (const side of [left, right]) for (const sample of side) energy += sample * sample;
  for (let frame = 0; frame < frameCount; frame += 1) {
    for (const [side, sign] of [1, -1].entries()) {
      const start = frame * FRAME;
      // The last frame can go on past the end.
      const mixed = new Float32Array(FRAME);
      for (let at = start; at < Math.min(left.length, start + FRAME); at += 1) {
        mixed[at - start] = (left[at]! + sign * right[at]!) / 2;
      }
      const powers = new Float64Array(BAND_COUNT);
      computeMagnitudeSpectrum(mixed).forEach((magnitude, bin) => {
        const hz = bin * hzPerBin;
        const power = (magnitude / (FRAME / 4)) ** 2;
        total += power;
        weighted += power * hz * hz;
        const band = Math.max(0, bandAt(hz));
        if (hz >= LOWEST_AUDIBLE_HZ && band < BAND_COUNT) powers[band]! += power;
      });
      bands.set(Array.from(powers, toDb), (2 * frame + side) * BAND_COUNT);
    }
  }
  const loudnessDb = toDb(energy / Math.max(1, 2 * left.length));
  const isSilent = loudnessDb < SILENCE_DB;
  return {
    loudnessDb: isSilent ? null : loudnessDb,
    brightnessHz: isSilent ? null : Math.sqrt(weighted / total),
    bands,
  };
}

/** How much two sounds differ, on average, in dB. Where one is a little longer, its end doesn't count. */
function distance(first: HeardSound, second: HeardSound): number {
  let loudest = SILENCE_DB;
  for (const { bands } of [first, second]) for (const band of bands) loudest = Math.max(loudest, band);
  const floor = Math.max(loudest - DEPTH_DB, SILENCE_DB);
  let sum = 0;
  let count = 0;
  first.bands.subarray(0, second.bands.length).forEach((band, index) => {
    const other = second.bands[index]!;
    if (band <= floor && other <= floor) return;
    sum += Math.abs(Math.max(band, floor) - Math.max(other, floor));
    count += 1;
  });
  return count === 0 ? 0 : sum / count;
}

/**
 * Whether someone could hear a change. Many synths sound a little different each time, which is
 * what `again` is for: the sound before the change, played once more.
 */
export function hasChanged(before: HeardSound, again: HeardSound, after: HeardSound): boolean {
  return distance(again, after) > Math.max(LEAST_CHANGE_DB, 1.5 * distance(before, again));
}

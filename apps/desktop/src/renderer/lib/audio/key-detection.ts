import {
  computeMagnitudeSpectrum,
  processFramesWithYield,
  type FrameLoopOptions,
} from "./audio-spectrum";

/** Long enough to tell neighboring bass notes apart, about 0.4 s at 22 kHz. */
const FRAME_SIZE = 8192;
const HOP_SIZE = 4096;
/** Above this, overtones outweigh played notes and pull the result a fifth up. */
const MIN_NOTE_HZ = 60;
const MAX_NOTE_HZ = 800;

/** How closely peaks must share one semitone grid. Drums and noise land anywhere. */
const MIN_TUNING_AGREEMENT = 0.2;
/** How closely the notes must fit a scale. Chords from unrelated keys fit none. */
const MIN_KEY_FIT = 0.7;
/** How far the key must beat the next one, or neighbors a fifth apart get mixed up. */
const MIN_KEY_LEAD = 0.06;

const PITCH_CLASS_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;
const PITCH_CLASS_OF_A = 9;
const A4_HZ = 440;
const CENTS_PER_OCTAVE = 1200;

/** Expected weight of each note, in semitones above the tonic. */
const SCALE_WEIGHTS = {
  major: [1, 0, 0.6, 0, 0.85, 0.55, 0, 0.95, 0, 0.65, 0, 0.45],
  minor: [1, 0, 0.55, 0.85, 0, 0.6, 0, 0.95, 0.5, 0, 0.55, 0.2],
} as const;
const SCALES = ["major", "minor"] as const;

export interface KeyEstimate {
  pitchClass: (typeof PITCH_CLASS_NAMES)[number];
  scale: (typeof SCALES)[number];
  confidence: number;
}

/**
 * The key of the audio, or null when it has no clear one. A major key and its
 * relative minor share every note, so the result can name either of the two.
 */
export async function detectKey(
  mono: Float32Array,
  sampleRate: number,
  options?: FrameLoopOptions,
): Promise<KeyEstimate | null> {
  const centsHistogram = await collectPitchPeaks(mono, sampleRate, options);
  const { offsetCents, agreement } = estimateTuning(centsHistogram);
  if (agreement < MIN_TUNING_AGREEMENT) return null;

  const [best, ...others] = rankKeys(foldToChroma(centsHistogram, offsetCents));
  const runnerUp = others.find((other) => !isRelativeKey(best!, other));
  const lead = best!.fit - runnerUp!.fit;
  if (best!.fit < MIN_KEY_FIT || lead < MIN_KEY_LEAD) return null;

  return {
    pitchClass: PITCH_CLASS_NAMES[best!.tonic]!,
    scale: best!.scale,
    // Follows how often generated loops with a known key came out right at each lead.
    confidence: Math.min(0.95, 0.6 + 2 * lead),
  };
}

/** Spectral peak strength by pitch, in cents above A within one octave. */
async function collectPitchPeaks(
  mono: Float32Array,
  sampleRate: number,
  options?: FrameLoopOptions,
): Promise<Float64Array> {
  const histogram = new Float64Array(CENTS_PER_OCTAVE);
  const hzPerBin = sampleRate / FRAME_SIZE;
  const firstBin = Math.ceil(MIN_NOTE_HZ / hzPerBin);
  const lastBin = Math.floor(MAX_NOTE_HZ / hzPerBin);
  const frameCount = Math.max(0, Math.floor((mono.length - FRAME_SIZE) / HOP_SIZE) + 1);

  await processFramesWithYield(frameCount, options, (frame) => {
    const start = frame * HOP_SIZE;
    const magnitudes = computeMagnitudeSpectrum(mono.subarray(start, start + FRAME_SIZE));
    for (let bin = firstBin; bin <= lastBin; bin += 1) {
      const magnitude = magnitudes[bin]!;
      const below = magnitudes[bin - 1]!;
      const above = magnitudes[bin + 1]!;
      if (magnitude <= below || magnitude < above) continue;
      const frequency = (bin + peakOffset(below, magnitude, above)) * hzPerBin;
      const cents = Math.round(CENTS_PER_OCTAVE * Math.log2(frequency / A4_HZ));
      histogram[modulo(cents, CENTS_PER_OCTAVE)]! += magnitude;
    }
  });
  return histogram;
}

/** Where a peak really sits between bins, from a parabola through log magnitudes. */
function peakOffset(below: number, peak: number, above: number): number {
  const floor = peak * 1e-6;
  const left = Math.log(Math.max(below, floor));
  const center = Math.log(peak);
  const right = Math.log(Math.max(above, floor));
  return (left - right) / (2 * (left - 2 * center + right));
}

/** How far the audio is tuned from A440, and how well its peaks agree on that (0 to 1). */
function estimateTuning(centsHistogram: Float64Array): { offsetCents: number; agreement: number } {
  let x = 0;
  let y = 0;
  let total = 0;
  centsHistogram.forEach((weight, cents) => {
    const angle = (2 * Math.PI * cents) / 100;
    x += weight * Math.cos(angle);
    y += weight * Math.sin(angle);
    total += weight;
  });
  return {
    offsetCents: (100 * Math.atan2(y, x)) / (2 * Math.PI),
    agreement: total > 0 ? Math.hypot(x, y) / total : 0,
  };
}

/** Note strengths from C to B, counting peaks less the further they sit from a note. */
function foldToChroma(centsHistogram: Float64Array, offsetCents: number): number[] {
  const chroma = Array.from({ length: 12 }, () => 0);
  centsHistogram.forEach((weight, cents) => {
    const semitones = (cents - offsetCents) / 100;
    const nearest = Math.round(semitones);
    chroma[modulo(nearest + PITCH_CLASS_OF_A, 12)]! +=
      weight * Math.cos(Math.PI * (semitones - nearest)) ** 2;
  });
  return chroma;
}

interface RankedKey {
  tonic: number;
  scale: KeyEstimate["scale"];
  fit: number;
}

function rankKeys(chroma: number[]): RankedKey[] {
  return chroma
    .flatMap((_, tonic) =>
      SCALES.map((scale) => {
        const weights = chroma.map((__, note) => SCALE_WEIGHTS[scale][modulo(note - tonic, 12)]!);
        return { tonic, scale, fit: correlation(chroma, weights) };
      }),
    )
    .toSorted((a, b) => b.fit - a.fit);
}

function isRelativeKey(a: RankedKey, b: RankedKey): boolean {
  const [major, minor] = a.scale === "major" ? [a, b] : [b, a];
  return a.scale !== b.scale && modulo(major.tonic - minor.tonic, 12) === 3;
}

function correlation(a: number[], b: number[]): number {
  const meanA = a.reduce((sum, value) => sum + value, 0) / a.length;
  const meanB = b.reduce((sum, value) => sum + value, 0) / b.length;
  let covariance = 0;
  let varianceA = 0;
  let varianceB = 0;
  a.forEach((value, index) => {
    const deltaA = value - meanA;
    const deltaB = b[index]! - meanB;
    covariance += deltaA * deltaB;
    varianceA += deltaA ** 2;
    varianceB += deltaB ** 2;
  });
  const spread = Math.sqrt(varianceA * varianceB);
  return spread > 0 ? covariance / spread : 0;
}

function modulo(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor;
}

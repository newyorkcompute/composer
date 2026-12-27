import { computeMagnitudeSpectrum } from "./audio-spectrum";

export const DRUMS = ["kick", "snare", "hat"] as const;
export type Drum = (typeof DRUMS)[number];

export interface DrumHit {
  drum: Drum;
  seconds: number;
}

const FRAME_SECONDS = 0.023;
const HOP_SECONDS = 0.0058;
/** An attack is measured against the sound this many frames earlier. */
const RISE_FRAMES = 3;
/** Two hits of one drum are never closer than this. */
const MIN_GAP_FRAMES = 9;
/** The level of a loud hit, so that one stray peak doesn't decide for all. */
const LOUD_HIT_RANK = 0.97;
/** A drum this far below the loudest one is only the others leaking through. */
const MIN_RELATIVE_LEVEL = 0.02;
/** A kick rises a little in the snare's bands too, so a snare beside one has to be this strong. */
const MIN_SNARE_BESIDE_KICK = 0.6;
const SAME_TIME_FRAMES = 4;

/**
 * What tells each drum apart: a hit has to rise in all of its bands, and stay up for
 * `holdFrames`. A snare sounds in both of its bands, a kick or a hat only in one.
 */
const DRUM_SHAPES: Record<
  Drum,
  {
    bandsHz: [min: number, max: number][];
    holdFrames: number;
    minStrength: number;
  }
> = {
  kick: { bandsHz: [[30, 120]], holdFrames: 2, minStrength: 0.4 },
  snare: {
    bandsHz: [
      [250, 500],
      [1000, 5000],
    ],
    holdFrames: 3,
    minStrength: 0.4,
  },
  hat: { bandsHz: [[8000, 16_000]], holdFrames: 0, minStrength: 0.12 },
};

/** The kick, snare and hi-hat hits of a drum part, in order. Toms and cymbals count as the nearest. */
export function detectDrums(mono: Float32Array, sampleRate: number): DrumHit[] {
  const levels = measureBands(mono, sampleRate);
  const kick = findHits(levels.kick, DRUM_SHAPES.kick);
  const hat = findHits(levels.hat, DRUM_SHAPES.hat);
  const allSnares = findHits(levels.snare, DRUM_SHAPES.snare);
  const snare = {
    ...allSnares,
    hits: allSnares.hits.filter(
      ({ frame, strength }) =>
        strength >= MIN_SNARE_BESIDE_KICK ||
        !kick.hits.some((other) => Math.abs(other.frame - frame) <= SAME_TIME_FRAMES),
    ),
  };
  const parts = { kick, snare, hat };
  const loudest = Math.max(...DRUMS.map((drum) => parts[drum].loudHit));
  return DRUMS.filter((drum) => parts[drum].loudHit > loudest * MIN_RELATIVE_LEVEL)
    .flatMap((drum) =>
      parts[drum].hits.map(({ frame }) => ({
        drum,
        seconds: frame * HOP_SECONDS,
      })),
    )
    .sort((a, b) => a.seconds - b.seconds);
}

interface FoundHits {
  loudHit: number;
  /** Strength is a share of the loud hit's. */
  hits: { frame: number; strength: number }[];
}

function findHits(
  bands: Float32Array[],
  { holdFrames, minStrength }: { holdFrames: number; minStrength: number },
): FoundHits {
  const rises = bands.map((levels) => riseOf(levels, holdFrames));
  const rise = rises[0]!.map(
    (_, frame) => rises.reduce((product, band) => product * band[frame]!, 1) ** (1 / rises.length),
  );
  const peaks = findPeaks(rise);
  const loudHit =
    peaks.map((frame) => rise[frame]!).toSorted((a, b) => a - b)[
      Math.floor(peaks.length * LOUD_HIT_RANK)
    ] ?? 0;
  return {
    loudHit,
    hits: peaks
      .map((frame) => ({ frame, strength: rise[frame]! / loudHit }))
      .filter(({ strength }) => strength >= minStrength),
  };
}

function measureBands(mono: Float32Array, sampleRate: number): Record<Drum, Float32Array[]> {
  const hop = HOP_SECONDS * sampleRate;
  const frameSize = 2 ** Math.round(Math.log2(FRAME_SECONDS * sampleRate));
  const hzPerBin = sampleRate / frameSize;
  const frameCount = Math.ceil(mono.length / hop);
  const empty = (drum: Drum) => DRUM_SHAPES[drum].bandsHz.map(() => new Float32Array(frameCount));
  const levels = {
    kick: empty("kick"),
    snare: empty("snare"),
    hat: empty("hat"),
  };
  const samples = new Float32Array(frameSize);
  for (let frame = 0; frame < frameCount; frame += 1) {
    const start = Math.round(frame * hop) - frameSize / 2;
    for (let i = 0; i < frameSize; i += 1) samples[i] = mono[start + i] ?? 0;
    const magnitudes = computeMagnitudeSpectrum(samples);
    for (const drum of DRUMS) {
      DRUM_SHAPES[drum].bandsHz.forEach(([min, max], band) => {
        const bins = magnitudes.subarray(
          Math.max(1, Math.round(min / hzPerBin)),
          Math.round(max / hzPerBin) + 1,
        );
        levels[drum][band]![frame] = Math.hypot(...bins);
      });
    }
  }
  return levels;
}

/** How much louder the quietest of the next frames is than a moment ago. */
function riseOf(levels: Float32Array, holdFrames: number): Float32Array {
  return levels.map((_, frame) => {
    const held = Math.min(...levels.subarray(frame, frame + holdFrames + 1));
    return Math.max(0, held - (levels[frame - RISE_FRAMES] ?? 0));
  });
}

function findPeaks(values: Float32Array): number[] {
  const peaks: number[] = [];
  values.forEach((value, index) => {
    const before = values.subarray(Math.max(0, index - MIN_GAP_FRAMES), index);
    const after = values.subarray(index + 1, index + MIN_GAP_FRAMES + 1);
    if (value > 0 && before.every((v) => v < value) && after.every((v) => v <= value)) {
      peaks.push(index);
    }
  });
  return peaks;
}

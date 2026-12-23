import { CUT_FADE_SECONDS } from "@composer/desktop/shared/audio-clip-playback-timing";

const FRAME_SECONDS = 0.004;
/** Long enough to span a cycle of the lowest bass, so that a held note is not a hit. */
const LOOKBACK_FRAMES = 8;
const MIN_GAP_FRAMES = 12;
/** An attack multiplies the energy of what sounded just before it. */
const MIN_ENERGY_RISE = 3;
/** 40 dB below the loudest frame. */
const MIN_RELATIVE_ENERGY = 1e-4;
/** Lifts attacks above sustained bass. */
const PRE_EMPHASIS = 0.9;
/** How far an attack has risen where the cut is placed. */
const ATTACK_START = 0.1;

/**
 * Where to cut audio so that each piece starts on a hit, in seconds. Cuts sit
 * just ahead of the attack, leaving room for the fade that hides them.
 */
export function detectHits(mono: Float32Array, sampleRate: number): number[] {
  const frameLength = Math.max(1, Math.round(FRAME_SECONDS * sampleRate));
  const samples = preEmphasize(mono);
  const energies = frameEnergies(samples, frameLength);
  const gate = maxOf(energies) * MIN_RELATIVE_ENERGY;
  if (gate === 0) return [];

  const hits: number[] = [];
  let lastFrame = -MIN_GAP_FRAMES;
  for (let frame = 1; frame < energies.length; frame += 1) {
    const energy = energies[frame]!;
    if (energy < gate || frame - lastFrame < MIN_GAP_FRAMES) continue;
    const before = maxOf(
      energies.subarray(Math.max(0, frame - LOOKBACK_FRAMES), frame),
    );
    if (energy < before * MIN_ENERGY_RISE) continue;
    lastFrame = frame;
    const attack = attackSample(samples, frame * frameLength, frameLength);
    hits.push(Math.max(0, attack / sampleRate - CUT_FADE_SECONDS));
  }
  return hits;
}

function preEmphasize(mono: Float32Array): Float32Array {
  const samples = new Float32Array(mono.length);
  for (let i = 1; i < mono.length; i += 1) {
    samples[i] = Math.abs(mono[i]! - PRE_EMPHASIS * mono[i - 1]!);
  }
  return samples;
}

function frameEnergies(samples: Float32Array, frameLength: number): Float32Array {
  const energies = new Float32Array(Math.floor(samples.length / frameLength));
  for (let frame = 0; frame < energies.length; frame += 1) {
    const start = frame * frameLength;
    let energy = 0;
    for (let i = start; i < start + frameLength; i += 1) {
      energy += samples[i]! * samples[i]!;
    }
    energies[frame] = energy;
  }
  return energies;
}

/** The first sample that stands out, which may be in the frame before the rise. */
function attackSample(
  samples: Float32Array,
  frameStart: number,
  frameLength: number,
): number {
  const searchStart = frameStart - frameLength;
  const before = maxOf(
    samples.subarray(
      Math.max(0, searchStart - LOOKBACK_FRAMES * frameLength),
      searchStart,
    ),
  );
  const peak = maxOf(samples.subarray(frameStart, frameStart + 2 * frameLength));
  const threshold = before + ATTACK_START * (peak - before);
  let sample = searchStart;
  while (sample < frameStart + frameLength && samples[sample]! <= threshold) {
    sample += 1;
  }
  return sample;
}

function maxOf(values: Float32Array): number {
  let max = 0;
  for (const value of values) max = Math.max(max, value);
  return max;
}

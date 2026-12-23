import { downsampleMono } from "./waveform-peaks";

export const MIN_PULSE_BPM = 70;
export const MAX_PULSE_BPM = 180;

const ENVELOPE_SAMPLE_RATE = 22_050;
const ENVELOPE_HOP = 128;
const PRE_EMPHASIS = 0.9;
const PULSE_SEARCH_STEP_BPM = 0.25;
const PULSE_LAGS_IN_BEATS = [1, 2, 4, 8];

/** Scores how strongly attacks repeat every beat, from about 0 (no pulse) to 1. */
export function measurePulse(mono: Float32Array, sampleRate: number) {
  const envelope = attackEnvelope(mono, sampleRate);
  const framesPerSecond =
    Math.min(sampleRate, ENVELOPE_SAMPLE_RATE) / ENVELOPE_HOP;
  let energy = 0;
  for (const value of envelope) energy += value * value;

  const correlations = new Map<number, number>();
  const correlationAt = (lag: number): number => {
    const cached = correlations.get(lag);
    if (cached !== undefined) return cached;
    let sum = 0;
    for (let i = lag; i < envelope.length; i += 1) {
      sum += envelope[i]! * envelope[i - lag]!;
    }
    const overlap = envelope.length / (envelope.length - lag);
    const value = energy > 0 ? (sum / energy) * overlap : 0;
    correlations.set(lag, value);
    return value;
  };

  const strengthAt = (bpm: number): number => {
    let total = 0;
    let count = 0;
    for (const beats of PULSE_LAGS_IN_BEATS) {
      const lag = Math.round((framesPerSecond * 60 * beats) / bpm);
      if (lag + 1 >= envelope.length * 0.75) break;
      total += Math.max(
        correlationAt(lag - 1),
        correlationAt(lag),
        correlationAt(lag + 1),
      );
      count += 1;
    }
    return count > 0 ? total / count : 0;
  };

  /** The best tempo by strength, weighted by how likely each tempo is. */
  const strongest = (likelihood: (bpm: number) => number = () => 1) => {
    let best = { bpm: MIN_PULSE_BPM, strength: 0 };
    let bestScore = 0;
    for (
      let bpm = MIN_PULSE_BPM;
      bpm <= MAX_PULSE_BPM;
      bpm += PULSE_SEARCH_STEP_BPM
    ) {
      const strength = strengthAt(bpm);
      const score = strength * likelihood(bpm);
      if (score > bestScore) {
        best = { bpm, strength };
        bestScore = score;
      }
    }
    return best;
  };

  return { strengthAt, strongest };
}

function attackEnvelope(mono: Float32Array, sampleRate: number): Float32Array {
  const samples = downsampleMono(mono, sampleRate, ENVELOPE_SAMPLE_RATE);
  const envelope = new Float32Array(Math.floor(samples.length / ENVELOPE_HOP));
  let previousLevel = 0;
  let sum = 0;
  for (let frame = 0; frame < envelope.length; frame += 1) {
    const center = frame * ENVELOPE_HOP;
    const start = Math.max(1, center - ENVELOPE_HOP);
    const end = Math.min(samples.length, center + ENVELOPE_HOP);
    let energy = 0;
    for (let i = start; i < end; i += 1) {
      // Pre-emphasis lifts attacks above sustained bass.
      const value = samples[i]! - PRE_EMPHASIS * samples[i - 1]!;
      energy += value * value;
    }
    const level = Math.log(1e-5 + energy / (2 * ENVELOPE_HOP));
    if (frame > 0) envelope[frame] = Math.max(0, level - previousLevel);
    previousLevel = level;
    sum += envelope[frame]!;
  }
  const mean = envelope.length > 0 ? sum / envelope.length : 0;
  return envelope.map((value) => value - mean);
}

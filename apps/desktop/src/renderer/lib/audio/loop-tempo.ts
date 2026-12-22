import { downsampleMono } from "./audio-dsp";

/**
 * Loops are cut to whole bars, so a file's length gives its tempo far more
 * reliably than its transients do. Transients only break ties here.
 */

const MIN_LOOP_BPM = 70;
const MAX_LOOP_BPM = 180;
const LOOP_LENGTHS_IN_BEATS = [4, 8, 16, 32, 64, 128];

/** A few samples: how far a loop cut to whole bars strays from the exact length. */
const EXACT_LENGTH_TOLERANCE_SECONDS = 0.0001;
/** Room for the padding MP3 encoders add. */
const PADDED_LENGTH_TOLERANCE = 0.015;
/** One bar is short enough for a one-shot to land on a whole BPM by chance. */
const MIN_BEATS_TO_TRUST_LENGTH = 8;
const MIN_PULSE = 0.3;

const ENVELOPE_SAMPLE_RATE = 22_050;
const ENVELOPE_HOP = 128;
const PRE_EMPHASIS = 0.9;
const PULSE_SEARCH_STEP_BPM = 0.25;
const PULSE_LAGS_IN_BEATS = [1, 2, 4, 8];

export interface LoopTempo {
  bpm: number;
  /** Length to give the clip: whole bars unless the tempo came from the name alone. */
  beats: number;
}

export interface LoopAudio {
  name: string;
  durationSeconds: number;
  mono: Float32Array;
  sampleRate: number;
}

/** Tempo of a loop, or null when it is unclear and the audio should be left alone. */
export function detectLoopTempo(audio: LoopAudio): LoopTempo | null {
  const { durationSeconds } = audio;
  if (!(durationSeconds > 0)) return null;

  const named = tempoFromName(audio.name);
  if (named !== null) {
    const beats = (durationSeconds * named) / 60;
    const loopBeats = LOOP_LENGTHS_IN_BEATS.find(
      (length) => Math.abs(beats / length - 1) <= PADDED_LENGTH_TOLERANCE,
    );
    if (loopBeats) return { bpm: named, beats: loopBeats };
    if (beats >= LOOP_LENGTHS_IN_BEATS[0]!) return { bpm: named, beats };
  }

  const candidates = LOOP_LENGTHS_IN_BEATS.flatMap((beats) => {
    const exactBpm = (beats * 60) / durationSeconds;
    const bpm = Math.round(exactBpm);
    return bpm >= MIN_LOOP_BPM && bpm <= MAX_LOOP_BPM
      ? [{ bpm, beats, exactBpm }]
      : [];
  });
  if (candidates.length === 0) return null;

  const exact = candidates.find(
    ({ bpm, beats }) =>
      Math.abs((beats * 60) / bpm - durationSeconds) <=
      EXACT_LENGTH_TOLERANCE_SECONDS,
  );
  // Files trimmed to a round length often match a whole BPM by coincidence.
  const isRoundLength =
    Math.abs(durationSeconds - Math.round(durationSeconds * 10) / 10) <=
    EXACT_LENGTH_TOLERANCE_SECONDS;
  if (exact && exact.beats >= MIN_BEATS_TO_TRUST_LENGTH && !isRoundLength) {
    return { bpm: exact.bpm, beats: exact.beats };
  }

  const pulse = createPulseMeter(audio.mono, audio.sampleRate);
  if (exact) {
    return pulse.strengthAt(exact.bpm) >= MIN_PULSE
      ? { bpm: exact.bpm, beats: exact.beats }
      : null;
  }

  const strongest = pulse.strongest();
  if (strongest.strength < MIN_PULSE) return null;
  const bpm = Math.round(strongest.bpm);
  const padded = candidates.find(
    ({ exactBpm }) => Math.abs(exactBpm / bpm - 1) <= PADDED_LENGTH_TOLERANCE,
  );
  return padded ? { bpm, beats: padded.beats } : null;
}

/** Reads the loop at half or double time when that needs less stretching. */
export function foldTempoToward(loop: LoopTempo, projectBpm: number): LoopTempo {
  const octaves = Math.round(Math.log2(projectBpm / loop.bpm));
  const factor = 2 ** octaves;
  return { bpm: loop.bpm * factor, beats: loop.beats * factor };
}

function tempoFromName(name: string): number | null {
  const match = /(?<!\d)(\d{2,3})[ _-]?bpm/i.exec(name);
  if (!match) return null;
  const bpm = Number(match[1]);
  return bpm >= 40 && bpm <= 240 ? bpm : null;
}

/** Scores how strongly attacks repeat every beat, from about 0 (no pulse) to 1. */
function createPulseMeter(mono: Float32Array, sampleRate: number) {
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

  const strongest = () => {
    let best = { bpm: MIN_LOOP_BPM, strength: 0 };
    for (
      let bpm = MIN_LOOP_BPM;
      bpm <= MAX_LOOP_BPM;
      bpm += PULSE_SEARCH_STEP_BPM
    ) {
      const strength = strengthAt(bpm);
      if (strength > best.strength) best = { bpm, strength };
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

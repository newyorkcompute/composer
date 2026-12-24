import { MAX_PULSE_BPM, MIN_PULSE_BPM, measurePulse } from "./pulse";

/**
 * Loops are cut to whole bars, so a file's length gives its tempo far more
 * reliably than its transients do. Transients only break ties here.
 */

const MIN_LOOP_BEATS = 3;
const MAX_LOOP_BEATS = 128;

/** Loops run for 1, 2, 4, 8 or more bars, so a bar's length decides which lengths to try. */
function loopLengthsInBeats(beatsPerBar: number): number[] {
  const lengths: number[] = [];
  for (let beats = beatsPerBar; beats <= MAX_LOOP_BEATS; beats *= 2) {
    if (beats >= MIN_LOOP_BEATS) lengths.push(beats);
  }
  return lengths;
}

/** A few samples: how far a loop cut to whole bars strays from the exact length. */
const EXACT_LENGTH_TOLERANCE_SECONDS = 0.0001;
/** Room for the padding MP3 encoders add. */
const PADDED_LENGTH_TOLERANCE = 0.015;
/** One bar is short enough for a one-shot to land on a whole BPM by chance. */
const MIN_BEATS_TO_TRUST_LENGTH = 8;
const MIN_PULSE = 0.3;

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
export function detectLoopTempo(audio: LoopAudio, beatsPerBar: number): LoopTempo | null {
  const { durationSeconds } = audio;
  if (!(durationSeconds > 0)) return null;

  const loopLengths = loopLengthsInBeats(beatsPerBar);
  const named = tempoFromName(audio.name);
  if (named !== null) {
    const beats = (durationSeconds * named) / 60;
    const loopBeats = loopLengths.find(
      (length) => Math.abs(beats / length - 1) <= PADDED_LENGTH_TOLERANCE,
    );
    if (loopBeats) return { bpm: named, beats: loopBeats };
    if (beats >= loopLengths[0]!) return { bpm: named, beats };
  }

  const candidates = loopLengths.flatMap((beats) => {
    const exactBpm = (beats * 60) / durationSeconds;
    const bpm = Math.round(exactBpm);
    return bpm >= MIN_PULSE_BPM && bpm <= MAX_PULSE_BPM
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

  const pulse = measurePulse(audio.mono, audio.sampleRate);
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

/** Halfway between slow and fast songs, by ratio. */
const TYPICAL_SONG_BPM = 100;

/** The loop as the first one in a song reads it: at the tempo in its name, or at a common one. */
export function readAsSongTempo(loop: LoopTempo, name: string): LoopTempo {
  return tempoFromName(name) === loop.bpm ? loop : foldTempoToward(loop, TYPICAL_SONG_BPM);
}

function tempoFromName(name: string): number | null {
  const match = /(?<!\d)(\d{2,3})[ _-]?bpm/i.exec(name);
  if (!match) return null;
  const bpm = Number(match[1]);
  return bpm >= 40 && bpm <= 240 ? bpm : null;
}

import {
  analyzeGridDurationDrift,
  type AudioClipAlignmentMode,
} from "@composer/song/audio-clip-alignment";
import type { BeatGrid } from "@composer/listen/fit-beat-grid";

/** Closer than this over the whole part, stretching would cost more than it gains. */
const MAX_TEMPO_DRIFT_SECONDS = 0.01;

/** Audio that starts this close after its first beat counts as starting on it. */
const MAX_EARLY_SECONDS = 0.015;
/** Skipping this much keeps the phrases of most music in place. */
const PHRASE_BARS = 4;

/** Lyria's tempo is a little off, so a first note without a clear beat can be this early. */
const MAX_EARLY_WITHOUT_BEAT_SECONDS = 0.05;

/**
 * Lyria sometimes leaves whole bars empty before it starts to play. Returns where
 * to start in the audio to leave those out, in seconds after `firstBeatSeconds`,
 * or 0 when there are none or when too little audio would be left.
 */
export function skipEmptyBars(input: {
  /** Null when the audio is silent or could not be measured. */
  soundStartSeconds: number | null;
  /** Null when the beats are unclear. The audio then counts as starting on one. */
  firstBeatSeconds: number | null;
  barSeconds: number;
  sourceDurationSeconds: number;
  partSeconds: number;
}): number {
  const { soundStartSeconds, firstBeatSeconds, barSeconds } = input;
  if (soundStartSeconds === null) return 0;
  const firstBeat = firstBeatSeconds ?? 0;
  const maxEarly =
    firstBeatSeconds === null ? MAX_EARLY_WITHOUT_BEAT_SECONDS : MAX_EARLY_SECONDS;
  const silence = soundStartSeconds - firstBeat;
  const emptyBars = Math.floor((silence + maxEarly) / barSeconds);
  if (emptyBars < 1) return 0;
  // Never cuts into a first note that comes just before the bar.
  const skipped = Math.min(emptyBars * barSeconds, silence);
  const hasSpareAudio =
    firstBeat + skipped + input.partSeconds <= input.sourceDurationSeconds;
  return hasSpareAudio ? skipped : 0;
}

/** Plays a part at the project's tempo and starts it on its own first beat. */
export function placeOnBeatGrid(input: {
  beatGrid: BeatGrid;
  soundStartSeconds: number | null;
  sourceDurationSeconds: number;
  requestedDurationBeats: number;
  tempoBpm: number;
  beatsPerBar: number;
  canSkipStart: boolean;
}) {
  const { beatGrid, sourceDurationSeconds, requestedDurationBeats, tempoBpm } = input;
  const partSeconds = (requestedDurationBeats * 60) / tempoBpm;
  const isInTempo =
    Math.abs(tempoBpm / beatGrid.bpm - 1) * partSeconds < MAX_TEMPO_DRIFT_SECONDS;
  const bpm = isInTempo ? tempoBpm : beatGrid.bpm;
  const sourceDurationBeats = (sourceDurationSeconds * bpm) / 60;
  const beatsPerSecond = bpm / 60;
  const { firstBeatSeconds } = beatGrid;
  const skippedSeconds = skipEmptyBars({
    soundStartSeconds: input.soundStartSeconds,
    firstBeatSeconds,
    barSeconds: input.beatsPerBar / beatsPerSecond,
    sourceDurationSeconds,
    partSeconds: requestedDurationBeats / beatsPerSecond,
  });
  const firstBeatOffset = resolveFirstBeatOffset({
    ...input,
    firstBeatSeconds: firstBeatSeconds + skippedSeconds,
    sourceDurationBeats,
    beatsPerSecond,
  });
  const partBeats = Math.min(
    requestedDurationBeats,
    sourceDurationBeats - firstBeatOffset,
  );
  const mode: AudioClipAlignmentMode = isInTempo ? "trim" : "stretch";
  return {
    sourceDurationBeats,
    requestedDurationBeats: partBeats,
    firstBeatOffset,
    analysis: analyzeGridDurationDrift({
      sourceDurationBeats: (sourceDurationSeconds * tempoBpm) / 60,
      // A stretched clip gets its speed from the beats in the whole file.
      requestedDurationBeats: isInTempo ? partBeats : sourceDurationBeats,
      tempoBpm,
    }),
    defaultMode: mode,
    modeChoices: [mode],
  };
}

/**
 * Where to start in the audio, in beats. When it starts just after its first
 * beat, a later phrase starts cleanly instead, so that the clip still begins on
 * the bar and repeats in time. Below 0 when there is no audio to spare for that.
 */
function resolveFirstBeatOffset(input: {
  firstBeatSeconds: number;
  beatsPerSecond: number;
  sourceDurationBeats: number;
  requestedDurationBeats: number;
  beatsPerBar: number;
  canSkipStart: boolean;
}): number {
  const { firstBeatSeconds } = input;
  const offset = firstBeatSeconds * input.beatsPerSecond;
  if (offset >= 0) return offset;
  if (firstBeatSeconds >= -MAX_EARLY_SECONDS) return 0;
  const nextPhrase = offset + PHRASE_BARS * input.beatsPerBar;
  const hasSpareAudio =
    nextPhrase + input.requestedDurationBeats <= input.sourceDurationBeats;
  return input.canSkipStart && hasSpareAudio ? nextPhrase : offset;
}

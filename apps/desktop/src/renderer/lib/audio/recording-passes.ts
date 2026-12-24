import type { Beat, MidiNote } from "@composer/song";
import { wrapBeatAtCycleEnd, type CycleBeatRange } from "./playback-cycle";
import type { SongPosition } from "./audio-engine-types";

const BEAT_EPSILON = 1e-3;

/** How far the clock and the song may disagree before the song must have jumped. */
const MAX_CLOCK_DIFFERENCE_MS = 250;

/** A note played this close to the end of the cycle and held is an early first note. */
const EARLY_NOTE_BEATS = 0.125;

/** One time round the cycle while recording. */
export interface RecordingPass {
  /** Where the pass begins, counting on from pass to pass. */
  unwrappedStartBeat: Beat;
  /** When its start and end are heard, on the `performance.now()` clock. */
  startMs: number;
  endMs: number;
  /** Whether all of it was recorded. The first and last pass can be cut short. */
  isWhole: boolean;
}

export interface RecordingSpan {
  start: SongPosition;
  end: SongPosition;
  cycle: CycleBeatRange;
  tempo: number;
  beatsPerBar: number;
}

/** Whether the cycle came round while recording. */
export function cameRound({ start, end, cycle }: RecordingSpan): boolean {
  return passIndex(end.unwrappedBeat, cycle) > passIndex(start.unwrappedBeat, cycle);
}

function passIndex(unwrappedBeat: Beat, cycle: CycleBeatRange): number {
  return Math.floor(
    (unwrappedBeat - cycle.startBeat + BEAT_EPSILON) / (cycle.endBeat - cycle.startBeat),
  );
}

/**
 * Every pass worth keeping. One cut short to under a bar is most likely the time it took to
 * press Stop, so it only counts when there is nothing longer. Null when the song did not
 * simply go round, as after a tempo change or a jump.
 */
export function recordingPasses(span: RecordingSpan): RecordingPass[] | null {
  const { start, end, cycle, tempo, beatsPerBar } = span;
  const beats = end.unwrappedBeat - start.unwrappedBeat;
  const elapsedMs = end.heardAtMs - start.heardAtMs;
  const expectedMs = (beats * 60_000) / tempo;
  if (beats <= 0 || Math.abs(elapsedMs - expectedMs) > MAX_CLOCK_DIFFERENCE_MS) return null;

  // Measured rather than taken from the tempo, as the two clocks drift apart over time.
  const msPerBeat = elapsedMs / beats;
  const msAt = (beat: Beat) => start.heardAtMs + (beat - start.unwrappedBeat) * msPerBeat;
  const cycleBeats = cycle.endBeat - cycle.startBeat;

  const first = passIndex(start.unwrappedBeat, cycle);
  const count = passIndex(end.unwrappedBeat, cycle) - first + 1;
  const passes = Array.from({ length: count }, (_, index) => {
    const from = cycle.startBeat + (first + index) * cycleBeats;
    const until = from + cycleBeats;
    const recordedBeats =
      Math.min(until, end.unwrappedBeat) - Math.max(from, start.unwrappedBeat);
    return {
      unwrappedStartBeat: from,
      startMs: msAt(from),
      endMs: msAt(until),
      isWhole: recordedBeats >= cycleBeats - BEAT_EPSILON,
      recordedBeats,
    };
  });
  const longest = Math.max(...passes.map(({ recordedBeats }) => recordedBeats));
  const minimum = Math.min(beatsPerBar, cycleBeats, longest) - BEAT_EPSILON;
  return passes
    .filter(({ recordedBeats }) => recordedBeats >= minimum)
    .map(({ recordedBeats: _, ...pass }) => pass);
}

/** The notes of each pass, moved to where the cycle is in the song. */
export function notesByPass(
  notes: readonly MidiNote[],
  passes: readonly RecordingPass[],
  cycle: CycleBeatRange,
): MidiNote[][] {
  return passes.map(({ unwrappedStartBeat }) => {
    const endBeat = unwrappedStartBeat + cycle.endBeat - cycle.startBeat;
    return notes.flatMap((note) => {
      const noteEnd = note.startBeat + note.durationBeats;
      const isEarly = (boundary: Beat) =>
        note.startBeat < boundary &&
        note.startBeat >= boundary - EARLY_NOTE_BEATS &&
        noteEnd > boundary;
      const isInPass = note.startBeat >= unwrappedStartBeat && note.startBeat < endBeat;
      if (isEarly(unwrappedStartBeat) || (isInPass && !isEarly(endBeat))) {
        const from = Math.max(note.startBeat, unwrappedStartBeat);
        return [
          {
            ...note,
            startBeat: from - unwrappedStartBeat + cycle.startBeat,
            durationBeats: Math.min(noteEnd, endBeat) - from,
          },
        ];
      }
      return [];
    });
  });
}

/** Lay all notes over each other, for a recording that cannot be told apart into passes. */
export function mergePasses(
  notes: readonly MidiNote[],
  cycle: CycleBeatRange | null,
): MidiNote[] {
  if (!cycle) return [...notes];
  return notes.map((note) => ({
    ...note,
    startBeat: wrapBeatAtCycleEnd(note.startBeat, cycle),
  }));
}

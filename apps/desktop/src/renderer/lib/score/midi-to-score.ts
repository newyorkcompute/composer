import type { NoteName, ScaleName } from "@composer/desktop/shared/music-theory";
import type { MidiNote } from "@/lib/project";
import {
  quantizeDurationBeats,
  type NoteDurationType,
} from "./duration";
import { keySignatureFifths } from "./pitch-spelling";

const ONSET_EPSILON = 1e-6;
export const SCORE_MAX_MEASURES = 64;

export type ScoreNoteEvent = {
  kind: "note";
  noteIds: string[];
  pitches: number[];
  startBeat: number;
  durationBeats: number;
  type: NoteDurationType;
  dots: 0 | 1 | 2;
};

export type ScoreRestEvent = {
  kind: "rest";
  startBeat: number;
  durationBeats: number;
  type: NoteDurationType;
  dots: 0 | 1 | 2;
};

export type ScoreEvent = ScoreNoteEvent | ScoreRestEvent;

export type ScoreMeasure = {
  index: number;
  startBeat: number;
  events: ScoreEvent[];
};

export type ScoreModel = {
  clef: "treble" | "bass";
  key: NoteName;
  scale: ScaleName;
  fifths: number;
  beatsPerBar: number;
  beatUnit: number;
  measures: ScoreMeasure[];
  /** True when the clip would need more than SCORE_MAX_MEASURES. */
  truncated: boolean;
};

export type ClipNotesToScoreOptions = {
  clipStartBeat: number;
  clipDurationBeats: number;
  key: NoteName;
  scale: ScaleName;
  beatsPerBar: number;
  beatUnit: number;
  clef?: "treble" | "bass";
};

type ActiveNote = {
  noteIds: string[];
  pitches: number[];
  startBeat: number;
  endBeat: number;
};

function chooseClef(pitches: number[], override?: "treble" | "bass"): "treble" | "bass" {
  if (override) return override;
  if (pitches.length === 0) return "treble";
  const avg = pitches.reduce((a, b) => a + b, 0) / pitches.length;
  return avg < 60 ? "bass" : "treble";
}

function clipLocalNotes(
  notes: readonly MidiNote[],
  clipStartBeat: number,
  clipDurationBeats: number,
): MidiNote[] {
  const clipEnd = clipDurationBeats;
  const result: MidiNote[] = [];
  for (const note of notes) {
    const localStart = note.startBeat - clipStartBeat;
    const localEnd = localStart + note.durationBeats;
    if (localEnd <= 0 || localStart >= clipEnd) continue;
    const clampedStart = Math.max(0, localStart);
    const clampedEnd = Math.min(clipEnd, localEnd);
    result.push({
      ...note,
      startBeat: clampedStart,
      durationBeats: clampedEnd - clampedStart,
    });
  }
  return result;
}

function buildActiveNotes(localNotes: MidiNote[]): ActiveNote[] {
  const sorted = [...localNotes].sort((a, b) => a.startBeat - b.startBeat);
  const groups: Map<number, MidiNote[]> = new Map();

  for (const note of sorted) {
    const key = Math.round(note.startBeat / ONSET_EPSILON) * ONSET_EPSILON;
    const existing = groups.get(key) ?? [];
    existing.push(note);
    groups.set(key, existing);
  }

  const active: ActiveNote[] = [];
  for (const [, group] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
    const startBeat = group[0].startBeat;
    const endBeat = Math.max(...group.map((n) => n.startBeat + n.durationBeats));
    active.push({
      noteIds: group.map((n) => n.id),
      pitches: group.map((n) => n.pitch),
      startBeat,
      endBeat,
    });
  }
  return active;
}

function makeNoteEvent(
  noteIds: string[],
  pitches: number[],
  startBeat: number,
  durationBeats: number,
  beatUnit: number,
): ScoreNoteEvent {
  const { type, dots, durationBeats: qDur } = quantizeDurationBeats(
    durationBeats,
    beatUnit,
  );
  return {
    kind: "note",
    noteIds,
    pitches,
    startBeat,
    durationBeats: qDur,
    type,
    dots,
  };
}

function makeRestEvent(
  startBeat: number,
  durationBeats: number,
  beatUnit: number,
): ScoreRestEvent {
  const { type, dots, durationBeats: qDur } = quantizeDurationBeats(
    durationBeats,
    beatUnit,
  );
  return {
    kind: "rest",
    startBeat,
    durationBeats: qDur,
    type,
    dots,
  };
}

/**
 * Long notes split at measure boundaries share noteIds (pseudo-ties for later rendering).
 */
function buildMeasureEvents(
  measureStart: number,
  measureEnd: number,
  activeNotes: ActiveNote[],
  noteIndex: number,
  beatUnit: number,
): { events: ScoreEvent[]; nextNoteIndex: number } {
  const events: ScoreEvent[] = [];
  let idx = noteIndex;
  let time = measureStart;

  while (time < measureEnd - ONSET_EPSILON) {
    while (idx < activeNotes.length && activeNotes[idx].endBeat <= time + ONSET_EPSILON) {
      idx++;
    }

    const current = activeNotes[idx];
    if (!current || current.startBeat >= measureEnd - ONSET_EPSILON) {
      if (current && current.startBeat > time + ONSET_EPSILON) {
        const restEnd = Math.min(current.startBeat, measureEnd);
        events.push(makeRestEvent(time, restEnd - time, beatUnit));
        time = restEnd;
        continue;
      }
      events.push(makeRestEvent(time, measureEnd - time, beatUnit));
      break;
    }

    if (current.startBeat > time + ONSET_EPSILON) {
      events.push(makeRestEvent(time, current.startBeat - time, beatUnit));
      time = current.startBeat;
      continue;
    }

    const segEnd = Math.min(current.endBeat, measureEnd);
    events.push(
      makeNoteEvent(
        current.noteIds,
        current.pitches,
        time,
        segEnd - time,
        beatUnit,
      ),
    );
    time = segEnd;
    if (current.endBeat <= measureEnd + ONSET_EPSILON) {
      idx++;
    }
  }

  return { events, nextNoteIndex: idx };
}

export function clipNotesToScoreModel(
  notes: readonly MidiNote[],
  options: ClipNotesToScoreOptions,
): ScoreModel {
  const {
    clipStartBeat,
    clipDurationBeats,
    key,
    scale,
    beatsPerBar,
    beatUnit,
    clef: clefOverride,
  } = options;

  const local = clipLocalNotes(notes, clipStartBeat, clipDurationBeats);
  const active = buildActiveNotes(local);
  const fifths = keySignatureFifths(key, scale);
  const clef = chooseClef(
    local.map((n) => n.pitch),
    clefOverride,
  );

  const measures: ScoreMeasure[] = [];
  let noteIndex = 0;
  const fullMeasureCount = Math.ceil(clipDurationBeats / beatsPerBar - ONSET_EPSILON) || 1;
  const truncated = fullMeasureCount > SCORE_MAX_MEASURES;
  const measureCount = Math.min(SCORE_MAX_MEASURES, fullMeasureCount);

  for (let measureIndex = 0; measureIndex < measureCount; measureIndex++) {
    const measureStart = measureIndex * beatsPerBar;
    const measureEnd = Math.min((measureIndex + 1) * beatsPerBar, clipDurationBeats);
    if (measureEnd <= measureStart) continue;

    const { events, nextNoteIndex } = buildMeasureEvents(
      measureStart,
      measureEnd,
      active,
      noteIndex,
      beatUnit,
    );
    noteIndex = nextNoteIndex;

    measures.push({
      index: measureIndex,
      startBeat: measureStart,
      events,
    });
  }

  return {
    clef,
    key,
    scale,
    fifths,
    beatsPerBar,
    beatUnit,
    measures,
    truncated,
  };
}
/** Full MIDI pitch range, from C-1 through G9. */
export const PIANO_LOW_PITCH = 0;
export const PIANO_HIGH_PITCH = 127;
export const PIANO_ROW_HEIGHT = 13;
export const PIANO_KEYBOARD_WIDTH = 52;
export const PIANO_SNAP_BEATS = 0.25;

export const PIANO_PITCH_COUNT = PIANO_HIGH_PITCH - PIANO_LOW_PITCH + 1;

const NOTE_NAMES = [
  "C",
  "C#",
  "D",
  "D#",
  "E",
  "F",
  "F#",
  "G",
  "G#",
  "A",
  "A#",
  "B",
] as const;

/** Row index 0 is the highest pitch (84). */
export function pitchToRowIndex(pitch: number): number {
  return PIANO_HIGH_PITCH - pitch;
}

export function rowIndexToPitch(row: number): number {
  return PIANO_HIGH_PITCH - row;
}

export function pitchToY(pitch: number, rowHeight = PIANO_ROW_HEIGHT): number {
  return pitchToRowIndex(pitch) * rowHeight;
}

export function clampPitch(pitch: number): number {
  return Math.max(PIANO_LOW_PITCH, Math.min(PIANO_HIGH_PITCH, pitch));
}

/** Convert a Y offset inside the grid to the nearest pitch row. */
export function pointToPitch(y: number, rowHeight = PIANO_ROW_HEIGHT): number {
  const row = Math.floor(y / rowHeight);
  return clampPitch(rowIndexToPitch(row));
}

export function isBlackKey(pitch: number): boolean {
  const note = ((pitch % 12) + 12) % 12;
  return note === 1 || note === 3 || note === 6 || note === 8 || note === 10;
}

export function isCNote(pitch: number): boolean {
  return pitch % 12 === 0;
}

export function midiNoteName(pitch: number): string {
  const note = ((pitch % 12) + 12) % 12;
  return NOTE_NAMES[note];
}

export function midiPitchLabel(pitch: number): string {
  return `${midiNoteName(pitch)}${Math.floor(pitch / 12) - 1}`;
}

/** Returns an octave-qualified label for C notes; null for other pitches. */
export function cNoteLabel(pitch: number): string | null {
  if (!isCNote(pitch)) return null;
  return midiPitchLabel(pitch);
}

export function pianoRollHeight(rowHeight = PIANO_ROW_HEIGHT): number {
  return PIANO_PITCH_COUNT * rowHeight;
}

/** Convert a project playhead beat to clip-local time when it is in range. */
export function projectBeatToClipBeat(
  projectBeat: number,
  clipStartBeat: number,
  clipDurationBeats: number,
): number | null {
  const localBeat = projectBeat - clipStartBeat;
  if (localBeat < 0 || localBeat > clipDurationBeats) return null;
  return localBeat;
}

/** Center a pitch in the viewport while respecting the roll's scroll bounds. */
export function centeredPianoScrollTop(
  pitch: number,
  viewportHeight: number,
  rowHeight = PIANO_ROW_HEIGHT,
): number {
  const rollHeight = pianoRollHeight(rowHeight);
  const maxScrollTop = Math.max(0, rollHeight - viewportHeight);
  const pitchCenter = pitchToY(clampPitch(pitch), rowHeight) + rowHeight / 2;
  return Math.min(maxScrollTop, Math.max(0, pitchCenter - viewportHeight / 2));
}

export function pitchRangeLabel(): string {
  return `${midiPitchLabel(PIANO_LOW_PITCH)}–${midiPitchLabel(PIANO_HIGH_PITCH)}`;
}

export type PianoRollRulerTick = {
  /** Clip-local beat position (x = localBeat * pixelsPerBeat). */
  localBeat: number;
  /** 1-based project bar number shown at this tick. */
  barNumber: number;
};

/** Inclusive project bar-boundary indices covered by a clip's project-time span. */
export function pianoRollRulerBarSpan(
  clipStartBeat: number,
  clipDurationBeats: number,
  beatsPerBar: number,
): { startBar: number; endBar: number } {
  if (!Number.isFinite(beatsPerBar) || beatsPerBar <= 0) {
    return { startBar: 0, endBar: 0 };
  }
  if (!Number.isFinite(clipDurationBeats) || clipDurationBeats <= 0) {
    return { startBar: 0, endBar: 0 };
  }
  const clipEndBeat = clipStartBeat + clipDurationBeats;
  return {
    startBar: Math.floor(clipStartBeat / beatsPerBar),
    endBar: Math.floor(clipEndBeat / beatsPerBar),
  };
}

/** Clip-local beat for a project bar boundary (may be negative when the clip starts mid-bar). */
export function projectBarBoundaryToClipLocalBeat(
  barIndex: number,
  clipStartBeat: number,
  beatsPerBar: number,
): number {
  return barIndex * beatsPerBar - clipStartBeat;
}

/**
 * Visible project bar ticks for the piano-roll ruler. Bar labels follow project bar numbers
 * even when the clip starts off a bar boundary.
 */
export function visiblePianoRollRulerTicks(params: {
  clipStartBeat: number;
  clipDurationBeats: number;
  scrollLeft: number;
  viewportWidth: number;
  pixelsPerBeat: number;
  beatsPerBar: number;
  overscanBeats?: number;
}): PianoRollRulerTick[] {
  const {
    clipStartBeat,
    clipDurationBeats,
    scrollLeft,
    viewportWidth,
    pixelsPerBeat,
    beatsPerBar,
  } = params;
  const overscanBeats = params.overscanBeats ?? 0;

  if (pixelsPerBeat <= 0 || beatsPerBar <= 0 || clipDurationBeats <= 0) {
    return [];
  }

  const visibleStartBeat = scrollLeft / pixelsPerBeat - overscanBeats;
  const visibleEndBeat =
    (scrollLeft + Math.max(0, viewportWidth)) / pixelsPerBeat + overscanBeats;

  const { startBar, endBar } = pianoRollRulerBarSpan(
    clipStartBeat,
    clipDurationBeats,
    beatsPerBar,
  );

  const ticks: PianoRollRulerTick[] = [];
  for (let bar = startBar; bar <= endBar; bar++) {
    const localBeat = projectBarBoundaryToClipLocalBeat(
      bar,
      clipStartBeat,
      beatsPerBar,
    );
    if (localBeat < visibleStartBeat || localBeat > visibleEndBeat) {
      continue;
    }
    ticks.push({ localBeat, barNumber: bar + 1 });
  }

  return ticks;
}

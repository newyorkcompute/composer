import { expandedMidiClipNotes, type MidiClip } from "@composer/song";

interface MiniMidiNoteRect {
  leftPercent: number;
  widthPercent: number;
  topPercent: number;
  heightPercent: number;
  isRepeat: boolean;
}

const MIN_NOTE_WIDTH_PX = 3;
const MIN_NOTE_HEIGHT_PX = 2;

const midiClipMiniNoteRectsCache = new WeakMap<
  MidiClip,
  readonly MiniMidiNoteRect[]
>();

export function getMidiClipMiniNoteRects(clip: MidiClip): readonly MiniMidiNoteRect[] {
  const cached = midiClipMiniNoteRectsCache.get(clip);
  if (cached) return cached;

  const rects = midiClipMiniNoteRects(clip);
  midiClipMiniNoteRectsCache.set(clip, rects);
  return rects;
}

export function midiClipMiniNoteRects(clip: MidiClip): MiniMidiNoteRect[] {
  const notes = expandedMidiClipNotes(clip);
  if (notes.length === 0 || clip.durationBeats <= 0) return [];

  const minPitch = Math.min(...notes.map((note) => note.pitch));
  const maxPitch = Math.max(...notes.map((note) => note.pitch));
  const pitchSpan = maxPitch - minPitch;
  const sourceIds = new Set(clip.notes.map((note) => note.id));
  const topPad = 8;
  const bottomPad = 4;
  const usable = 100 - topPad - bottomPad;
  const heightPercent =
    pitchSpan === 0
      ? 14
      : Math.max(5, Math.min(12, usable / (pitchSpan + 1)));

  return notes.map((note) => {
    const relativeStart = note.startBeat - clip.startBeat;
    const relativeEnd = relativeStart + note.durationBeats;
    const left = clampFraction(relativeStart / clip.durationBeats);
    const right = clampFraction(relativeEnd / clip.durationBeats);
    const topPercent =
      pitchSpan === 0
        ? topPad + (usable - heightPercent) * 0.5
        : topPad + ((maxPitch - note.pitch) / pitchSpan) * (usable - heightPercent);
    return {
      leftPercent: left * 100,
      widthPercent: Math.max(1.8, (right - left) * 100),
      topPercent,
      heightPercent,
      isRepeat: !sourceIds.has(note.id),
    };
  });
}

/**
 * A clip's notes as two SVG paths, in pixels: one element however many notes there are.
 * `repeats` holds the notes that come from looping the clip.
 */
export function midiClipNotePaths(
  clip: MidiClip,
  widthPx: number,
  heightPx: number,
): { notes: string; repeats: string } {
  const paths = { notes: "", repeats: "" };
  for (const rect of getMidiClipMiniNoteRects(clip)) {
    // Whole pixels keep the edges sharp.
    const left = Math.round((rect.leftPercent / 100) * widthPx);
    const right = Math.round(((rect.leftPercent + rect.widthPercent) / 100) * widthPx);
    const top = Math.round((rect.topPercent / 100) * heightPx);
    const bottom = Math.round(((rect.topPercent + rect.heightPercent) / 100) * heightPx);
    paths[rect.isRepeat ? "repeats" : "notes"] += roundedRectPath(
      left,
      top,
      Math.max(MIN_NOTE_WIDTH_PX, right - left),
      Math.max(MIN_NOTE_HEIGHT_PX, bottom - top),
    );
  }
  return paths;
}

/** Corners with a radius of one pixel. */
function roundedRectPath(x: number, y: number, width: number, height: number): string {
  return (
    `M${x + 1} ${y}h${width - 2}a1 1 0 0 1 1 1v${height - 2}a1 1 0 0 1-1 1` +
    `h${2 - width}a1 1 0 0 1-1-1v${2 - height}a1 1 0 0 1 1-1z`
  );
}

function clampFraction(value: number): number {
  return Math.min(1, Math.max(0, value));
}

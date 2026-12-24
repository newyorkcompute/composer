import { expandedMidiClipNotes, type MidiClip } from "@composer/song";

export interface MiniMidiNoteRect {
  id: string;
  leftPercent: number;
  widthPercent: number;
  topPercent: number;
  heightPercent: number;
  isRepeat: boolean;
}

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
      id: note.id,
      leftPercent: left * 100,
      widthPercent: Math.max(1.8, (right - left) * 100),
      topPercent,
      heightPercent,
      isRepeat: !sourceIds.has(note.id),
    };
  });
}

function clampFraction(value: number): number {
  return Math.min(1, Math.max(0, value));
}

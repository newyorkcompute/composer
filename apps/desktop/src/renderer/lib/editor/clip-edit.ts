import {
  expandedMidiClipNotes,
  sourceDurationForMidiClip,
  type AudioClip,
  type Beat,
  type MidiClip,
  type MidiNote,
} from "@/lib/project";

export const CLIP_SNAP_BEATS = 0.25;
export const MIN_CLIP_VISUAL_WIDTH_PX = 24;

export interface MiniMidiNoteRect {
  id: string;
  leftPercent: number;
  widthPercent: number;
  topPercent: number;
  heightPercent: number;
  isRepeat: boolean;
}

export function snapClipBeat(beat: Beat, snap = CLIP_SNAP_BEATS): Beat {
  return Math.round(beat / snap) * snap;
}

export function projectEndBeat(lengthBars: number, beatsPerBar: number): Beat {
  return lengthBars * beatsPerBar;
}

export function moveMidiClip(
  clip: MidiClip,
  rawDeltaBeats: Beat,
  maxBeat: Beat,
  snap = CLIP_SNAP_BEATS,
): MidiClip {
  const delta = clampedMoveDelta(
    clip.startBeat,
    clip.durationBeats,
    rawDeltaBeats,
    maxBeat,
    snap,
  );
  if (delta === 0) return clip;
  return {
    ...clip,
    startBeat: clip.startBeat + delta,
    notes: shiftNotes(clip.notes, delta),
  };
}

export function moveAudioClip(
  clip: AudioClip,
  rawDeltaBeats: Beat,
  maxBeat: Beat,
  snap = CLIP_SNAP_BEATS,
): AudioClip {
  const delta = clampedMoveDelta(
    clip.startBeat,
    clip.durationBeats,
    rawDeltaBeats,
    maxBeat,
    snap,
  );
  if (delta === 0) return clip;
  return {
    ...clip,
    startBeat: clip.startBeat + delta,
  };
}

export function resizeMidiClipLoop(
  clip: MidiClip,
  rawDurationBeats: Beat,
  maxBeat: Beat,
  snap = CLIP_SNAP_BEATS,
): MidiClip {
  const sourceDuration = sourceDurationForMidiClip(clip);
  const maxDuration = Math.max(sourceDuration, maxBeat - clip.startBeat);
  const durationBeats = clampBeat(
    snapClipBeat(rawDurationBeats, snap),
    sourceDuration,
    maxDuration,
  );
  if (durationBeats === clip.durationBeats && clip.loopLengthBeats === sourceDuration) {
    return clip;
  }

  return {
    ...clip,
    durationBeats,
    loopOffsetBeats: clip.loopOffsetBeats ?? 0,
    loopLengthBeats: sourceDuration,
  };
}

export function midiClipMiniNoteRects(clip: MidiClip): MiniMidiNoteRect[] {
  const notes = expandedMidiClipNotes(clip);
  if (notes.length === 0 || clip.durationBeats <= 0) return [];

  const minPitch = Math.min(...notes.map((note) => note.pitch));
  const maxPitch = Math.max(...notes.map((note) => note.pitch));
  const pitchSpan = maxPitch - minPitch;
  const sourceIds = new Set(clip.notes.map((note) => note.id));

  return notes.map((note) => {
    const relativeStart = note.startBeat - clip.startBeat;
    const relativeEnd = relativeStart + note.durationBeats;
    const left = clampBeat(relativeStart / clip.durationBeats, 0, 1);
    const right = clampBeat(relativeEnd / clip.durationBeats, 0, 1);
    const topPercent =
      pitchSpan === 0
        ? 47
        : 8 + ((maxPitch - note.pitch) / pitchSpan) * 78;
    return {
      id: note.id,
      leftPercent: left * 100,
      widthPercent: Math.max(0.6, (right - left) * 100),
      topPercent,
      heightPercent: 6,
      isRepeat: !sourceIds.has(note.id),
    };
  });
}

export function shiftNotes(notes: readonly MidiNote[], deltaBeats: Beat): MidiNote[] {
  return notes.map((note) => ({
    ...note,
    startBeat: note.startBeat + deltaBeats,
  }));
}

function clampedMoveDelta(
  startBeat: Beat,
  durationBeats: Beat,
  rawDeltaBeats: Beat,
  maxBeat: Beat,
  snap: Beat,
): Beat {
  const snappedStart = snapClipBeat(startBeat + rawDeltaBeats, snap);
  const nextStart = clampBeat(snappedStart, 0, Math.max(0, maxBeat - durationBeats));
  return nextStart - startBeat;
}

function clampBeat(value: Beat, min: Beat, max: Beat): Beat {
  return Math.min(max, Math.max(min, value));
}

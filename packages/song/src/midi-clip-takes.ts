import {
  expandedMidiClipNotesInRange,
  expandedMidiClipNotesOverlappingRange,
  isMidiClipLooping,
} from "./clip-loop";
import { createClipId } from "./helpers";
import { MIN_NOTE_BEATS } from "./project-file";
import type { Beat, MidiClip, MidiClipTake, MidiNote } from "./types";

/** The number of the take a clip is playing. */
export function activeMidiTakeNumber(clip: MidiClip): number {
  return clip.take?.number ?? 1;
}

/** Every take of a clip, including the one it is playing, oldest first. */
export function midiClipTakes(clip: MidiClip): MidiClipTake[] {
  const playing: MidiClipTake = {
    number: activeMidiTakeNumber(clip),
    id: clip.take?.id,
    startBeat: clip.startBeat,
    notes: clip.notes,
  };
  return [playing, ...(clip.otherTakes ?? [])].sort(
    (left, right) => left.number - right.number,
  );
}

/** A shorter rest of a cut note can't be saved, and nobody would hear it. */
export const isNoteLongEnough = ({ durationBeats }: { durationBeats: Beat }) =>
  durationBeats >= MIN_NOTE_BEATS;

/** The notes of a take where the clip is now, cut to its length. */
function notesInClip(clip: MidiClip, take: MidiClipTake): MidiNote[] {
  const shift = clip.startBeat - take.startBeat;
  return notesWithin(
    take.notes.map((note) => ({ ...note, startBeat: note.startBeat + shift })),
    clip.startBeat,
    clip.startBeat + clip.durationBeats,
  );
}

/** Notes between two beats, cut where they reach past them. */
export function notesWithin(notes: readonly MidiNote[], startBeat: Beat, endBeat: Beat): MidiNote[] {
  return notes.flatMap((note) => {
    // Subtracting could make a whole note a little too short.
    if (note.startBeat >= startBeat && note.startBeat + note.durationBeats <= endBeat) return [note];
    const from = Math.max(note.startBeat, startBeat);
    const until = Math.min(note.startBeat + note.durationBeats, endBeat);
    const cut = { ...note, startBeat: from, durationBeats: until - from };
    return isNoteLongEnough(cut) ? [cut] : [];
  });
}

function playMidiTake(clip: MidiClip, take: MidiClipTake, takes: readonly MidiClipTake[]): MidiClip {
  const otherTakes = takes.filter(({ number }) => number !== take.number);
  return {
    ...clip,
    notes: notesInClip(clip, take),
    take: { number: take.number, id: take.id },
    otherTakes: otherTakes.length > 0 ? otherTakes : undefined,
  };
}

/** Play another take in the same place. */
export function selectMidiClipTake(clip: MidiClip, takeNumber: number): MidiClip {
  const next = clip.otherTakes?.find(({ number }) => number === takeNumber);
  return next ? playMidiTake(clip, next, midiClipTakes(clip)) : clip;
}

/** Add a take and play it. The clip keeps every earlier one. */
export function addMidiClipTake(clip: MidiClip, notes: readonly MidiNote[]): MidiClip {
  const takes = midiClipTakes(clip);
  const take = {
    number: takes.at(-1)!.number + 1,
    id: createClipId("take"),
    startBeat: clip.startBeat,
    notes,
  };
  return playMidiTake(clip, take, takes);
}

/** How many notes a looping clip plays. A short loop in a long clip can stand for millions. */
export function loopedNoteCount(clip: MidiClip): number {
  const endBeat = clip.startBeat + clip.durationBeats;
  return expandedMidiClipNotesOverlappingRange(clip, clip.startBeat, endBeat, 0).totalCount;
}

/**
 * The same clip with its loop written out as notes, in every take. A loop belongs to the whole
 * clip, so notes for all of its length could otherwise not play as another take.
 * Null if a take would get more notes than `maxNotes`.
 */
export function writeOutMidiClipLoop(
  clip: MidiClip,
  nextNoteId: () => string,
  maxNotes: number,
): MidiClip | null {
  if (!isMidiClipLooping(clip)) return clip;
  const playingNumber = activeMidiTakeNumber(clip);
  const endBeat = clip.startBeat + clip.durationBeats;
  const looped = midiClipTakes(clip).map((take) => ({
    number: take.number,
    id: take.id,
    // The playing take repeats from where its notes start, also before the clip. Others are cut first.
    clip: take.number === playingNumber ? clip : { ...clip, notes: notesInClip(clip, take) },
  }));
  if (looped.some((take) => loopedNoteCount(take.clip) > maxNotes)) return null;
  const takes = looped.map((take) => ({
    number: take.number,
    id: take.id,
    startBeat: clip.startBeat,
    notes: expandedMidiClipNotesInRange(take.clip, clip.startBeat, endBeat)
      .filter(isNoteLongEnough)
      .map((note) => ({ ...note, id: nextNoteId() })),
  }));
  const playing = takes.find(({ number }) => number === playingNumber)!;
  const { loopOffsetBeats: _offset, loopLengthBeats: _length, ...unlooped } = clip;
  return playMidiTake(unlooped, playing, takes);
}

/** Drop takes, moving to the newest one left if the playing one goes. */
export function removeMidiClipTakes(
  clip: MidiClip,
  takeNumbers: readonly number[],
): MidiClip {
  const removed = new Set(takeNumbers);
  const kept = midiClipTakes(clip).filter(({ number }) => !removed.has(number));
  const playing =
    kept.find(({ number }) => number === activeMidiTakeNumber(clip)) ?? kept.at(-1);
  return playing ? playMidiTake(clip, playing, kept) : clip;
}

/** For a copy of a clip, since no two notes in a project share an id. */
export function withNewTakeNoteIds(
  takes: readonly MidiClipTake[] | undefined,
  nextNoteId: () => string,
): MidiClipTake[] | undefined {
  return takes?.map((take) => ({
    ...take,
    notes: take.notes.map((note) => ({ ...note, id: nextNoteId() })),
  }));
}

import { splitAudioClipAtBeat } from "./clip-edit";
import { trackCrossfades } from "./clip-crossfades";
import { expandedMidiClipNotes, isMidiClipLooping } from "./clip-loop";
import { createClipId } from "./helpers";
import {
  activeMidiTakeNumber,
  isNoteLongEnough,
  loopedNoteCount,
  midiClipTakes,
  selectMidiClipTake,
} from "./midi-clip-takes";
import { isSameData } from "./same-data";
import type { AudioClip, Beat, MidiClip, MidiNote } from "./types";

const EPSILON = 1e-6;

export function clipSpan(clips: readonly Pick<MidiClip, "startBeat" | "durationBeats">[]): {
  startBeat: Beat;
  endBeat: Beat;
} {
  return {
    startBeat: Math.min(...clips.map(({ startBeat }) => startBeat)),
    endBeat: Math.max(...clips.map(({ startBeat, durationBeats }) => startBeat + durationBeats)),
  };
}

export function inOrder<Clip extends { startBeat: Beat }>(clips: readonly Clip[]): Clip[] {
  return [...clips].sort((left, right) => left.startBeat - right.startBeat);
}

/** The takes that every clip has, such as the pieces of a clip that was split. */
function sharedTakeNumbers([first, ...rest]: readonly MidiClip[]): number[] {
  const numbersOf = (clip: MidiClip) => midiClipTakes(clip).map(({ number }) => number);
  const playing = activeMidiTakeNumber(first!);
  if (rest.some((clip) => activeMidiTakeNumber(clip) !== playing)) return [];
  return numbersOf(first!).filter(
    (number) => number !== playing && rest.every((clip) => numbersOf(clip).includes(number)),
  );
}

/** Every note that is long enough to save. A loop's end can leave less of one. */
function writtenOutNotes(clips: readonly MidiClip[]): MidiNote[] {
  return clips.flatMap(expandedMidiClipNotes).filter(isNoteLongEnough);
}

/** How many notes `expandedMidiClipNotes` gives. */
function noteCount(clip: MidiClip): number {
  // Without a loop, notes outside the clip play too.
  return isMidiClipLooping(clip) ? loopedNoteCount(clip) : clip.notes.length;
}

/**
 * One clip with the notes of all of them where they were. Loops are written out.
 * Null if a take would get more notes than `maxNotes`.
 */
export function joinMidiClips(clips: readonly MidiClip[], maxNotes: number): MidiClip | null {
  const ordered = inOrder(clips);
  const { startBeat, endBeat } = clipSpan(clips);
  const takes = sharedTakeNumbers(ordered).map((number) => ({
    number,
    clips: ordered.map((clip) => selectMidiClipTake(clip, number)),
  }));
  const isTooFull = [ordered, ...takes.map((take) => take.clips)].some(
    (pieces) => pieces.reduce((total, clip) => total + noteCount(clip), 0) > maxNotes,
  );
  if (isTooFull) return null;
  const otherTakes = takes.map(({ number, clips: pieces }) => ({
    number,
    id: joinedTake(pieces)?.id,
    startBeat,
    notes: writtenOutNotes(pieces),
  }));
  return {
    ...ordered[0]!,
    startBeat,
    durationBeats: endBeat - startBeat,
    loopOffsetBeats: undefined,
    loopLengthBeats: undefined,
    notes: writtenOutNotes(ordered),
    take: joinedTake(ordered),
    otherTakes: otherTakes.length > 0 ? otherTakes : undefined,
  };
}

/** The take that all of them play a piece of. Pieces of different takes make a new one. */
function joinedTake([first, ...rest]: readonly MidiClip[]): MidiClip["take"] {
  const number = activeMidiTakeNumber(first!);
  const isSame = rest.every(
    (clip) => activeMidiTakeNumber(clip) === number && clip.take?.id === first!.take?.id,
  );
  return isSame ? first!.take : { number, id: createClipId("take") };
}

/** Rounds away what adding up beats leaves behind. */
function rounded(value: unknown): unknown {
  return typeof value === "number" ? Math.round(value / EPSILON) : value;
}

/** Whether two clips are heard the same, whatever they are called. */
function soundsTheSame(left: AudioClip, right: AudioClip): boolean {
  const sound = (clip: AudioClip) => {
    const anonymous = { ...clip, id: "", name: "", color: undefined, sampleProfile: undefined };
    return Object.fromEntries(Object.entries(anonymous).map(([key, value]) => [key, rounded(value)]));
  };
  return isSameData(sound(left), sound(right));
}

/** The clip that gives these two when it is split between them, or null. */
function unsplit(left: AudioClip, right: AudioClip): AudioClip | null {
  const fadeOut = ({ fadeOutBeats, fadeOutOffsetBeats }: AudioClip, fadeOutAnchorBeats: Beat) => ({
    fadeOutBeats,
    fadeOutOffsetBeats,
    fadeOutAnchorBeats,
  });
  // A split inside the fade out leaves its start with the left clip.
  // Anchors count from the start of their clip, and 0 stands for its end.
  const anchor = right.fadeOutAnchorBeats && right.startBeat - left.startBeat + right.fadeOutAnchorBeats;
  const fadeOuts = [fadeOut(right, anchor), fadeOut(left, 0)];
  const loopLengths = new Set([left.loopLengthBeats, right.loopLengthBeats, left.durationBeats]);
  for (const loopLengthBeats of loopLengths) {
    for (const fades of fadeOuts) {
      const durationBeats = right.startBeat + right.durationBeats - left.startBeat;
      const joined = { ...left, durationBeats, loopLengthBeats, ...fades };
      const split = splitAudioClipAtBeat(joined, right.startBeat);
      const isWhole =
        split &&
        !split.trailing &&
        soundsTheSame(split.left, left) &&
        soundsTheSame(split.right, right);
      if (isWhole) return joined;
    }
  }
  return null;
}

/**
 * One clip of the same file, when the clips follow each other in it as they do after a split.
 * Null when only new audio can hold them all.
 */
export function rejoinAudioClips(clips: readonly AudioClip[]): AudioClip | null {
  const [first, ...rest] = inOrder(clips);
  return rest.reduce<AudioClip | null>(
    (joined, clip) => joined && unsplit(joined, clip),
    first ?? null,
  );
}

/** Where these clips of a track crossfade with its other clips. */
function crossfadesWithOthers(trackClips: readonly AudioClip[], clips: readonly AudioClip[]) {
  const own = new Map(clips.map((clip) => [clip.id, clip]));
  return trackCrossfades(trackClips).flatMap(({ outgoingId, incomingId, ...crossfade }) => {
    const outgoing = own.get(outgoingId);
    const incoming = own.get(incomingId);
    if (!outgoing === !incoming) return [];
    return outgoing
      ? [{ ...crossfade, otherId: incomingId, hasOwnFade: outgoing.fadeOutBeats > 0 }]
      : [{ ...crossfade, otherId: outgoingId, hasOwnFade: incoming!.fadeInBeats > 0 }];
  });
}

/** Whether the other clips of the track still crossfade the same once these are one clip. */
export function keepsCrossfades(
  trackClips: readonly AudioClip[],
  clips: readonly AudioClip[],
  joined: AudioClip,
): boolean {
  const others = trackClips.filter(({ id }) => !clips.some((clip) => clip.id === id));
  return isSameData(
    crossfadesWithOthers(trackClips, clips),
    crossfadesWithOthers([...others, joined], [joined]),
  );
}

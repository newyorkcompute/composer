import { splitAudioClipAtBeat } from "./clip-edit";
import { expandedMidiClipNotes } from "./clip-loop";
import { activeMidiTakeNumber, midiClipTakes, selectMidiClipTake } from "./midi-clip-takes";
import { isSameData } from "./same-data";
import type { AudioClip, Beat, MidiClip } from "./types";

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

/** One clip with the notes of all of them where they were. Loops are written out. */
export function joinMidiClips(clips: readonly MidiClip[]): MidiClip {
  const ordered = inOrder(clips);
  const { startBeat, endBeat } = clipSpan(clips);
  const otherTakes = sharedTakeNumbers(ordered).map((number) => ({
    number,
    startBeat,
    notes: ordered.flatMap((clip) => expandedMidiClipNotes(selectMidiClipTake(clip, number))),
  }));
  return {
    ...ordered[0]!,
    startBeat,
    durationBeats: endBeat - startBeat,
    loopOffsetBeats: undefined,
    loopLengthBeats: undefined,
    notes: ordered.flatMap((clip) => expandedMidiClipNotes(clip)),
    take: otherTakes.length > 0 ? ordered[0]!.take : undefined,
    otherTakes: otherTakes.length > 0 ? otherTakes : undefined,
  };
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
  const fadeOuts = [fadeOut(right, right.fadeOutAnchorBeats), fadeOut(left, 0)];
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

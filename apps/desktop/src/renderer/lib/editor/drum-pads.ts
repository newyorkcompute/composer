import { normalizeMidiClipLoop, type Beat, type MidiTrack } from "@composer/song";
import type { DrumKitId } from "@composer/song/instruments";
import { drumRows } from "./drum-steps";

export type DrumPad = {
  letter: string;
  /** The physical key, so the pads keep their shape on other keyboard layouts. */
  code: string;
  /** Null for a pad that the kit has no sound for. */
  sound: { pitch: number; name: string } | null;
};

/** Four pads a row, where the left hand rests: kick, snare and hats on the home keys. */
const PADS: readonly (readonly [letter: string, pitch: number])[] = [
  ["Q", 41],
  ["W", 45],
  ["E", 48],
  ["R", 49],
  ["A", 36],
  ["S", 38],
  ["D", 42],
  ["F", 46],
  ["Z", 39],
  ["X", 37],
  ["C", 56],
  ["V", 51],
];
/** How long a pad stays lit after the song plays its drum. */
const LIT_BEATS = 0.2;

/** The pads of a drum track. Sounds without a pad of their own go where the kit has none. */
export function drumPads(track: MidiTrack, kit: DrumKitId): DrumPad[] {
  const rows = drumRows(track, kit, []);
  const rowOf = (pitch: number) => rows.find(({ pitches }) => pitches.includes(pitch));
  const placed = new Set(PADS.map(([, pitch]) => rowOf(pitch)));
  const spare = rows.filter((row) => !placed.has(row));
  return PADS.map(([letter, pitch]) => {
    const own = rowOf(pitch);
    const sound = own ? { pitch, name: own.name } : (spare.shift() ?? null);
    return {
      letter,
      code: `Key${letter}`,
      sound: sound && { pitch: sound.pitch, name: sound.name },
    };
  });
}

/** The pitches that the track's clips have just hit at a place in the song. */
export function pitchesHitAt(track: MidiTrack, beat: Beat): number[] {
  return track.clips.flatMap((clip) => {
    const { sourceStartBeat, loopLengthBeats, clipEndBeat } = normalizeMidiClipLoop(clip);
    const local = beat - sourceStartBeat;
    if (local < 0 || beat >= clipEndBeat) return [];
    const sourceBeat = sourceStartBeat + (local % loopLengthBeats);
    return clip.notes
      .filter(({ startBeat }) => sourceBeat >= startBeat && sourceBeat < startBeat + LIT_BEATS)
      .map(({ pitch }) => pitch);
  });
}

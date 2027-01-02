import { getInstrument } from "./instruments";
import { NOTE_NAMES, type NoteName, type ScaleName } from "./music-theory";
import { MAX_PITCH_SEMITONES } from "./project-file";
import type { AudioClip, MidiClip, MidiNote, Project, Track, TrackId } from "./types";

const OCTAVE = 12;
const MAX_NOTE_PITCH = 127;

/** Semitones above the root. */
const SCALE_STEPS: Record<ScaleName, readonly number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  naturalMinor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  locrian: [0, 1, 3, 5, 6, 8, 10],
  harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
  melodicMinor: [0, 2, 3, 5, 7, 9, 11],
};

/** The root's place in the major scale that has the same notes, or for the last two nearly. */
const PLACE_IN_MAJOR: Record<ScaleName, number> = {
  major: 0,
  dorian: 2,
  phrygian: 4,
  lydian: 5,
  mixolydian: 7,
  naturalMinor: 9,
  locrian: 11,
  harmonicMinor: 9,
  melodicMinor: 9,
};

export interface KeyChange {
  key: NoteName;
  scale: ScaleName;
  /** Audio tracks known to hold only drums. Others are told by their names. */
  drumTrackIds?: readonly TrackId[];
}

export interface KeyChangeResult {
  project: Project;
  /** How far the audio moved, and the notes too unless they changed scale. */
  semitones: number;
  /** Whether each note went to the same step of the new scale, as from major to minor. */
  notesChangedScale: boolean;
  /** Tracks left as they are because they hold drums. */
  drumTracks: readonly Track[];
}

/**
 * Moves the music to another key, the shortest way, and leaves drums alone.
 *
 * Audio can only move up or down as a whole. So when the scale changes in a song with
 * audio, everything moves together, to where its notes fit the new key. Without audio
 * to clash with, notes change scale themselves.
 */
export function moveToKey(
  project: Project,
  { key, scale, drumTrackIds = [] }: KeyChange,
): KeyChangeResult {
  const drumTracks = project.tracks.filter(
    (track) => track.clips.length > 0 && (drumTrackIds.includes(track.id) || holdsDrums(track)),
  );
  const pitched = project.tracks.filter((track) => !drumTracks.includes(track));
  const hasAudio = pitched.some((track) => track.kind === "audio" && track.clips.length > 0);
  const notesChangedScale = scale !== project.scale && !hasAudio;

  const root = NOTE_NAMES.indexOf(project.key);
  const rootMove = NOTE_NAMES.indexOf(key) - root;
  const semitones = shortestMove(
    notesChangedScale
      ? rootMove
      : rootMove - PLACE_IN_MAJOR[scale] + PLACE_IN_MAJOR[project.scale],
  );
  const movePitch = (pitch: number) =>
    withinOctaves(
      pitch +
        semitones +
        (notesChangedScale ? scaleStepMove(pitch - root, project.scale, scale) : 0),
      0,
      MAX_NOTE_PITCH,
    );

  const tracks = project.tracks.map((track) => {
    if (drumTracks.includes(track)) return track;
    return track.kind === "midi"
      ? { ...track, clips: track.clips.map((clip) => withPitches(clip, movePitch)) }
      : { ...track, clips: track.clips.map((clip) => repitched(clip, semitones)) };
  });
  return {
    project: { ...project, key, scale, tracks },
    semitones,
    notesChangedScale,
    drumTracks,
  };
}

const DRUM_WORDS = new Set([
  "perc",
  "percussion",
  "kick",
  "kicks",
  "snare",
  "snares",
  "hat",
  "hats",
  "hihat",
  "hihats",
  "clap",
  "claps",
  "cymbal",
  "cymbals",
  "shaker",
  "tambourine",
]);

export function isDrumName(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.includes("drum") || lower.split(/[^a-z]+/).some((word) => DRUM_WORDS.has(word))
  );
}

/** Audio has no instrument to go by, only the name of its track or of all its clips. */
export function holdsDrums(track: Track): boolean {
  if (track.kind === "midi") return getInstrument(track.instrumentId).isDrumKit;
  return isDrumName(track.name) || track.clips.every(({ name }) => isDrumName(name));
}

function remainder(value: number, size: number): number {
  return ((value % size) + size) % size;
}

/** The same change of key, at most half an octave up or down. */
function shortestMove(semitones: number): number {
  const up = remainder(semitones, OCTAVE);
  return up > OCTAVE / 2 ? up - OCTAVE : up;
}

/** Notes outside the old scale have no step in the new one, and stay. */
function scaleStepMove(aboveRoot: number, from: ScaleName, to: ScaleName): number {
  const step = SCALE_STEPS[from].indexOf(remainder(aboveRoot, OCTAVE));
  return step < 0 ? 0 : SCALE_STEPS[to][step]! - SCALE_STEPS[from][step]!;
}

function withinOctaves(semitones: number, lowest: number, highest: number): number {
  if (semitones > highest) return semitones - OCTAVE;
  return semitones < lowest ? semitones + OCTAVE : semitones;
}

function withPitches(clip: MidiClip, movePitch: (pitch: number) => number): MidiClip {
  const moved = (notes: readonly MidiNote[]) =>
    notes.map((note) => ({ ...note, pitch: movePitch(note.pitch) }));
  return {
    ...clip,
    notes: moved(clip.notes),
    ...(clip.otherTakes && {
      otherTakes: clip.otherTakes.map((take) => ({ ...take, notes: moved(take.notes) })),
    }),
  };
}

/** Audio already at the limit goes to the same note in another octave. */
function repitched(clip: AudioClip, semitones: number): AudioClip {
  const pitchSemitones = withinOctaves(
    (clip.pitchSemitones ?? 0) + semitones,
    -MAX_PITCH_SEMITONES,
    MAX_PITCH_SEMITONES,
  );
  return { ...clip, pitchSemitones: pitchSemitones || undefined };
}

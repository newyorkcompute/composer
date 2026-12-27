import { z } from "zod";
import { NOTE_NAMES, transposeNoteName, type NoteName } from "./music-theory";
import type { AudioClip, ClipId, Project, ProjectPatch } from "./types";

const MAX_CHORDS = 2_000;
const MAX_BASS_NOTES = 5_000;
const MAX_DRUM_HITS = 10_000;
const MIN_CHORD_SECONDS = 0.01;

const secondsSchema = z.number().finite().min(0).max(86_400);
const confidenceSchema = z.number().min(0).max(1);
/** Set by the user, so listening again leaves it alone. */
const byHandSchema = z.literal(true).optional();

const profileChordSchema = z.object({
  root: z.enum(NOTE_NAMES),
  quality: z.enum(["major", "minor"]),
  startSeconds: secondsSchema,
  endSeconds: secondsSchema,
  confidence: confidenceSchema,
});

/** What was heard in an audio file. Every time is in seconds of the file, and every pitch as recorded. */
export const sampleProfileSchema = z.object({
  /** The profile says nothing about a clip that has moved on to another file. */
  assetPath: z.string().min(1).max(512),
  /** The part of the file that was listened to. */
  startSeconds: secondsSchema,
  endSeconds: secondsSchema,
  fileSeconds: secondsSchema,
  tempo: z
    .object({
      bpm: z.number().finite().min(20).max(400),
      confidence: confidenceSchema,
      byHand: byHandSchema,
    })
    .optional(),
  key: z
    .object({
      root: z.enum(NOTE_NAMES),
      scale: z.enum(["major", "minor"]),
      confidence: confidenceSchema,
      byHand: byHandSchema,
    })
    .optional(),
  /** In order. Stretches with no clear chord are left out. */
  chords: z.array(profileChordSchema).max(MAX_CHORDS),
  /** Stretches of `chords` that the user corrected, also where they said there is no chord. */
  chordsByHand: z
    .array(z.object({ startSeconds: secondsSchema, endSeconds: secondsSchema }))
    .max(MAX_CHORDS)
    .optional(),
  /** Missing until the file was split into stems. Empty when it has no bass. */
  bass: z
    .array(
      z.object({
        pitch: z.number().int().min(0).max(127),
        startSeconds: secondsSchema,
        endSeconds: secondsSchema,
      }),
    )
    .max(MAX_BASS_NOTES)
    .optional(),
  /** Missing until the file was split into stems. Empty when it has no drums. */
  drums: z
    .array(
      z.object({
        drum: z.enum(["kick", "snare", "hat"]),
        seconds: secondsSchema,
      }),
    )
    .max(MAX_DRUM_HITS)
    .optional(),
});

export type SampleProfile = z.infer<typeof sampleProfileSchema>;
export type ProfileChord = SampleProfile["chords"][number];
export type ProfileKey = NonNullable<SampleProfile["key"]>;

export interface ChordName {
  root: NoteName;
  quality: ProfileChord["quality"];
}

interface Stretch {
  startSeconds: number;
  endSeconds: number;
}

/** What is known about the file a clip plays, or undefined before anyone listened to it. */
export function clipSampleProfile(
  clip: Pick<AudioClip, "assetPath" | "sampleProfile">,
): SampleProfile | undefined {
  return clip.sampleProfile?.assetPath === clip.assetPath ? clip.sampleProfile : undefined;
}

/** Says what a stretch of the file plays. Null means that it has no chord. */
export function correctChord(
  profile: SampleProfile,
  { startSeconds, endSeconds }: Stretch,
  chord: ChordName | null,
): SampleProfile {
  const stretch = { startSeconds, endSeconds };
  const added = chord ? [{ ...stretch, ...chord, confidence: 1 }] : [];
  return {
    ...profile,
    chords: inOrder([...cutOut(profile.chords, stretch), ...added]),
    chordsByHand: inOrder([...cutOut(profile.chordsByHand ?? [], stretch), stretch]),
  };
}

/** A newer profile of the same file, with everything the user had corrected in the older one. */
export function keepCorrections(
  heard: SampleProfile,
  previous: SampleProfile | undefined,
): SampleProfile {
  if (!previous) return heard;
  const corrected = (previous.chordsByHand ?? []).reduce<SampleProfile>(
    (profile, stretch) => ({
      ...profile,
      chords: inOrder([
        ...cutOut(profile.chords, stretch),
        ...previous.chords.flatMap((chord) => within(chord, stretch)),
      ]),
    }),
    heard,
  );
  return {
    ...corrected,
    chordsByHand: previous.chordsByHand,
    tempo: previous.tempo?.byHand ? previous.tempo : heard.tempo,
    key: previous.key?.byHand ? previous.key : heard.key,
    bass: heard.bass ?? previous.bass,
    drums: heard.drums ?? previous.drums,
  };
}

/** Files are listened to as recorded, so a repitched clip plays its profile higher or lower. */
export function transposeProfile(profile: SampleProfile, semitones: number): SampleProfile {
  if (semitones === 0) return profile;
  const move = <Named extends { root: NoteName }>(named: Named): Named => ({
    ...named,
    root: transposeNoteName(named.root, semitones),
  });
  return {
    ...profile,
    key: profile.key && move(profile.key),
    chords: profile.chords.map(move),
    bass: profile.bass?.map((note) => ({
      ...note,
      pitch: Math.min(127, Math.max(0, note.pitch + semitones)),
    })),
  };
}

/**
 * Saves a profile on a clip and on the others that play the same file, so that they never
 * disagree. Clips that know another part of a long file keep what they have.
 */
export function sampleProfilePatches(
  project: Project,
  clipId: ClipId,
  profile: SampleProfile,
): ProjectPatch[] {
  const belongsTo = (clip: AudioClip) => {
    if (clip.assetPath !== profile.assetPath) return false;
    const known = clipSampleProfile(clip);
    return (
      clip.id === clipId ||
      !known ||
      (known.startSeconds === profile.startSeconds && known.endSeconds === profile.endSeconds)
    );
  };
  return project.tracks.flatMap((track) =>
    track.kind === "audio"
      ? track.clips.filter(belongsTo).map((clip) => ({
          type: "replaceAudioClip" as const,
          trackId: track.id,
          clipId: clip.id,
          clip: { ...clip, sampleProfile: profile },
        }))
      : [],
  );
}

function cutOut<Item extends Stretch>(items: readonly Item[], hole: Stretch): Item[] {
  return items.flatMap((item) => [
    ...within(item, { startSeconds: 0, endSeconds: hole.startSeconds }),
    ...within(item, { startSeconds: hole.endSeconds, endSeconds: Infinity }),
  ]);
}

/** The part of an item inside a stretch, unless next to nothing is left of it. */
function within<Item extends Stretch>(item: Item, stretch: Stretch): Item[] {
  const startSeconds = Math.max(item.startSeconds, stretch.startSeconds);
  const endSeconds = Math.min(item.endSeconds, stretch.endSeconds);
  return endSeconds - startSeconds >= MIN_CHORD_SECONDS
    ? [{ ...item, startSeconds, endSeconds }]
    : [];
}

function inOrder<Item extends Stretch>(items: Item[]): Item[] {
  return items.toSorted((a, b) => a.startSeconds - b.startSeconds);
}

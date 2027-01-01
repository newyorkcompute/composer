import { playedClips } from "@composer/song/take-pieces";
import { mapFileBeatsToSeconds } from "@composer/desktop/shared/audio-clip-playback-timing";
import { MAX_NOTES_PER_CLIP } from "@composer/song/project-file";
import { PITCH_SAMPLE_RATE } from "@composer/listen/pitch-track";
import {
  createClipId,
  createEmptyMidiTrack,
  createNoteId,
  forwardSourceOffsetBeats,
  normalizeTrackName,
  sourceDurationForAudioClip,
  type AudioClip,
  type MidiTrack,
  type TrackSample,
} from "@composer/song";
import type { InstrumentId } from "@composer/song/instrument-ids";
import { decodeMono } from "@/lib/audio/decode-mono";
import { getOrCreate } from "@/lib/audio/get-or-create";
import { hearNotes } from "@/lib/audio/hear-notes";
import { hitCutBeats, sliceAudioClip } from "./audio-clip-slice";

const NOTE_VELOCITY = 100;
/** Middle C, for a sound without a clear note. */
export const DEFAULT_PITCH = 60;
/** Where drum kits start. */
const FIRST_PAD = 36;
/** As many as the keys above the first pad. */
const MAX_PADS = 128 - FIRST_PAD;
/** Enough to hear the note of a long recording. */
const MAX_LISTEN_SECONDS = 6;
/** What stands in for the drum kit of a track that gets a sample on all its keys. */
export const KEYS_INSTRUMENT_ID: InstrumentId = "basic-synth";

/**
 * The key that a sound was played at, or null without a clear one. Fails if the file can't be
 * read.
 */
export async function findSamplePitch({
  assetPath,
  part,
}: Pick<TrackSample, "assetPath" | "part">): Promise<number | null> {
  const { mono } = await decodeMono(assetPath, PITCH_SAMPLE_RATE);
  const start = Math.round((part?.startSeconds ?? 0) * PITCH_SAMPLE_RATE);
  const end = Math.min(
    start + MAX_LISTEN_SECONDS * PITCH_SAMPLE_RATE,
    Math.round((part?.endSeconds ?? Infinity) * PITCH_SAMPLE_RATE),
  );
  const notes = await hearNotes(mono.slice(start, end)).catch(() => []);
  const longest = notes.toSorted(
    (a, b) => b.endSeconds - b.startSeconds - (a.endSeconds - a.startSeconds),
  )[0];
  return longest ? Math.min(127, Math.max(0, longest.pitch)) : null;
}

/**
 * What a clip plays of its file, once if it loops. Leaves out stretching and moved hits. Null for
 * a part of a take that has no sound.
 */
function clipSample(whole: AudioClip, tempoBpm: number): Omit<TrackSample, "pitch"> | null {
  // A sample is one file, so of a clip that combines takes it is the longest part.
  const [clip] = playedClips([whole]).toSorted((a, b) => b.durationBeats - a.durationBeats);
  if (!clip) return null;
  const toSeconds = (beats: number) => mapFileBeatsToSeconds(beats, tempoBpm, clip.alignment);
  const start = forwardSourceOffsetBeats(clip);
  return {
    name: clip.name,
    assetPath: clip.assetPath,
    part: {
      startSeconds: Math.max(0, toSeconds(start)),
      endSeconds: toSeconds(start + sourceDurationForAudioClip(clip)),
      ...(clip.reversedFromBeats !== undefined && { isReversed: true }),
    },
  };
}

/** A track with samples, and a clip whose notes play them where the audio clips are. */
function samplerTrack(
  name: string,
  instrumentId: InstrumentId,
  samples: readonly TrackSample[],
  hits: readonly { clip: AudioClip; pitch: number }[],
): MidiTrack {
  const track = createEmptyMidiTrack(normalizeTrackName(name)!);
  const startBeat = Math.min(...hits.map(({ clip }) => clip.startBeat));
  const endBeat = Math.max(...hits.map(({ clip }) => clip.startBeat + clip.durationBeats));
  return {
    ...track,
    instrumentId,
    samples,
    clips: [
      {
        id: createClipId(),
        trackId: track.id,
        name: track.name,
        startBeat,
        durationBeats: endBeat - startBeat,
        locked: false,
        notes: hits.map(({ clip, pitch }) => ({
          id: createNoteId(),
          pitch,
          startBeat: clip.startBeat,
          durationBeats: sourceDurationForAudioClip(clip),
          velocity: NOTE_VELOCITY,
        })),
      },
    ],
  };
}

/** A new track that plays a clip on all keys. Fails if its file can't be read. */
export async function clipOnKeysTrack(clip: AudioClip, tempoBpm: number): Promise<MidiTrack> {
  const sample = clipSample(clip, tempoBpm);
  if (!sample) throw new Error("The clip plays no sound.");
  const shift = clip.pitchSemitones ?? 0;
  // Without a note to go by, middle C plays the clip as it sounds now.
  const pitch = (await findSamplePitch(sample)) ?? DEFAULT_PITCH - shift;
  return samplerTrack(
    `${clip.name} keys`,
    KEYS_INSTRUMENT_ID,
    [{ ...sample, pitch }],
    [{ clip, pitch: Math.min(127, Math.max(0, pitch + shift)) }],
  );
}

/** Slices that play the same sound, such as on every pass of a loop, share a pad. */
function soundKey({ assetPath, part }: Omit<TrackSample, "pitch">): string {
  const milliseconds = (seconds: number) => Math.round(seconds * 1000);
  return JSON.stringify([
    assetPath,
    part && [milliseconds(part.startSeconds), milliseconds(part.endSeconds), part.isReversed],
  ]);
}

/**
 * A new drum kit with a pad for every hit of the clips, in the order in which they play. Fails if
 * a file can't be read.
 */
export async function clipsOnPadsTrack(
  clips: readonly AudioClip[],
  tempoBpm: number,
): Promise<MidiTrack> {
  const slices = await Promise.all(
    clips.map(async (clip) => sliceAudioClip(clip, await hitCutBeats(clip, tempoBpm), tempoBpm)),
  );
  const samples = new Map<string, TrackSample>();
  const hits: { clip: AudioClip; pitch: number }[] = [];
  for (const clip of slices.flat().sort((a, b) => a.startBeat - b.startBeat)) {
    const sample = clipSample(clip, tempoBpm);
    if (!sample) continue;
    const key = soundKey(sample);
    if (!samples.has(key) && samples.size === MAX_PADS) continue;
    const { pitch } = getOrCreate(samples, key, () => ({
      ...sample,
      name: normalizeTrackName(`${samples.size + 1} ${clip.name}`)!,
      pitch: FIRST_PAD + samples.size,
    }));
    hits.push({ clip, pitch });
  }
  if (hits.length === 0) throw new Error("The clips play no sound.");
  return samplerTrack(
    `${clips[0]!.name} pads`,
    "drum-kit",
    [...samples.values()],
    hits.slice(0, MAX_NOTES_PER_CLIP),
  );
}

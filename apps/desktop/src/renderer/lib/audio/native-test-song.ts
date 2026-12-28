import {
  DEMO_PROJECT,
  type AudioClip,
  type AudioTrack,
  type MidiTrack,
  type Project,
  type TrackPlugin,
} from "@composer/song";
import { createDefaultTrackAutomation } from "@composer/song/track-automation";
import { createDefaultTrackInserts } from "@composer/song/track-inserts";
import { DEFAULT_AUDIO_CLIP_FIELDS } from "@composer/song/types";

export function audioClip(id: string, changes: Partial<AudioClip> = {}): AudioClip {
  return {
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    id,
    trackId: "track",
    name: id,
    startBeat: 0,
    durationBeats: 4,
    assetPath: `assets/${id}.wav`,
    locked: false,
    ...changes,
  };
}

/** A song that the native engine can play: one audio track, at 120 BPM. */
export function audioSong(
  track: Partial<AudioTrack> = {},
  changes: Partial<Project> = {},
): Project {
  return {
    ...DEMO_PROJECT,
    tempo: 120,
    lengthBars: 4,
    masterVolume: 1,
    masterInserts: [],
    masterAutomation: [],
    groups: [],
    sharedEffects: [],
    tracks: [
      {
        id: "track",
        name: "Track",
        kind: "audio",
        mute: false,
        solo: false,
        volume: 0.5,
        pan: -0.25,
        locked: false,
        inserts: createDefaultTrackInserts(),
        automation: createDefaultTrackAutomation(),
        clips: [audioClip("clip")],
        ...track,
      },
    ],
    ...changes,
  };
}

/** The same song with a track after it that plays one note, from beat 1 to 3, through a plugin. */
export function pluginSong(
  plugin: TrackPlugin | undefined = { name: "Serum" },
  changes: Partial<MidiTrack> = {},
): Project {
  const song = audioSong();
  const lead: MidiTrack = {
    ...song.tracks[0]!,
    id: "lead",
    name: "Lead",
    kind: "midi",
    instrumentId: "saw-lead",
    plugin,
    clips: [
      {
        id: "notes",
        trackId: "lead",
        name: "Notes",
        startBeat: 0,
        durationBeats: 4,
        notes: [{ id: "note", pitch: 60, startBeat: 1, durationBeats: 2, velocity: 127 }],
        locked: false,
      },
    ],
    ...changes,
  };
  return { ...song, tracks: [...song.tracks, lead] };
}

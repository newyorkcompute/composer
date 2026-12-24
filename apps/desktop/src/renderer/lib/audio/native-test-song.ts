import {
  DEMO_PROJECT,
  type AudioClip,
  type AudioTrack,
  type Project,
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

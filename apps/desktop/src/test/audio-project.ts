import { DEMO_PROJECT, type AudioClip, type Project } from "@composer/song";
import { createDefaultTrackAutomation } from "@composer/song/track-automation";
import { createDefaultTrackInserts } from "@composer/song/track-inserts";

export function wavBytes(size = 12): Uint8Array {
  const bytes = new Uint8Array(size);
  bytes.set(Buffer.from("RIFF"), 0);
  bytes.set(Buffer.from("WAVE"), 8);
  return bytes;
}

export function audioClip(assetPath: string, id = "clip-audio"): AudioClip {
  return {
    id,
    trackId: "trk-audio",
    name: "Take",
    startBeat: 0,
    durationBeats: 4,
    assetPath,
    sourceOffsetBeats: 0,
    gain: 1,
    fadeInBeats: 0,
    fadeOutBeats: 0,
    fadeInOffsetBeats: 0,
    fadeOutOffsetBeats: 0,
    fadeOutAnchorBeats: 0,
    locked: false,
  };
}

export function projectWithAudioClips(...clips: AudioClip[]): Project {
  return {
    ...DEMO_PROJECT,
    tracks: [
      ...DEMO_PROJECT.tracks,
      {
        id: "trk-audio",
        name: "Audio",
        kind: "audio",
        mute: false,
        solo: false,
        volume: 1,
        pan: 0,
        locked: false,
        inserts: createDefaultTrackInserts(),
        automation: createDefaultTrackAutomation(),
        clips,
      },
    ],
  };
}

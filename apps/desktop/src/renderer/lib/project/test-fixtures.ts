import type { AudioTrack } from "./types";

/** Local audio track fixture for tests that need audio selection without DEMO_PROJECT vocals. */
export const DEMO_AUDIO_TRACK: AudioTrack = {
  id: "trk-vox",
  name: "Vocals",
  kind: "audio",
  mute: false,
  solo: false,
  volume: 0.75,
  pan: 0,
  locked: false,
  clips: [],
};

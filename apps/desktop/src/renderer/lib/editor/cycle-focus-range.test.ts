import { describe, expect, it } from "vitest";
import {
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  DEMO_PROJECT,
  type AudioClip,
} from "@composer/song";
import { cycleFocusRange } from "./cycle-focus-range";

function clip(id: string, startBeat: number, durationBeats: number): AudioClip {
  return {
    id,
    trackId: "track",
    name: id,
    startBeat,
    durationBeats,
    assetPath: "assets/loop.wav",
    locked: false,
    ...DEFAULT_AUDIO_CLIP_FIELDS,
  };
}

function project(clips: AudioClip[], clipIds: string[] = []) {
  return {
    ...DEMO_PROJECT,
    tracks: [{ ...createEmptyAudioTrack("Audio"), id: "track", clips }],
    selection: { ...DEMO_PROJECT.selection, clipIds },
  };
}

describe("cycleFocusRange", () => {
  const clips = [clip("a", 4, 4), clip("b", 9, 2), clip("c", 16, 4)];

  it("covers the whole bars of the selected clips", () => {
    expect(cycleFocusRange(project(clips, ["b"]), 0)).toEqual({ startBeat: 8, endBeat: 12 });
    expect(cycleFocusRange(project(clips, ["a", "b"]), 0)).toEqual({ startBeat: 4, endBeat: 12 });
  });

  it("covers the song when the playhead has run past it", () => {
    expect(cycleFocusRange(project(clips), 20)).toEqual({ startBeat: 0, endBeat: 20 });
  });

  it("leaves the choice to the playhead otherwise", () => {
    expect(cycleFocusRange(project(clips), 12)).toBeNull();
    expect(cycleFocusRange(project([]), 200)).toBeNull();
  });
});

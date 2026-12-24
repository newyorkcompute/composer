import { describe, expect, it } from "vitest";
import { createEmptyAudioTrack, DEFAULT_AUDIO_CLIP_FIELDS } from "./index";
import { DEMO_PROJECT } from "./demo";
import { endAtLastClip, songEndBeat } from "./song-end";

function projectEndingAt(beat: number, mute = false) {
  const track = createEmptyAudioTrack("Loop");
  const clip = {
    id: "clip",
    trackId: track.id,
    name: "Loop",
    startBeat: 0,
    durationBeats: beat,
    assetPath: "assets/loop.wav",
    locked: false,
    ...DEFAULT_AUDIO_CLIP_FIELDS,
  };
  return {
    ...DEMO_PROJECT,
    lengthBars: 32,
    tracks: [{ ...track, mute, clips: [clip] }],
  };
}

describe("endAtLastClip", () => {
  it.each([
    ["on a bar line", 16, 4],
    ["within a bar", 17, 5],
    ["past the project", 200, 32],
  ])("handles a clip that ends %s", (_, beat, bars) => {
    expect(endAtLastClip(projectEndingAt(beat)).lengthBars).toBe(bars);
  });

  it("counts muted tracks, and leaves an empty project alone", () => {
    expect(endAtLastClip(projectEndingAt(16, true)).lengthBars).toBe(4);
    const empty = { ...DEMO_PROJECT, tracks: [] };
    expect(endAtLastClip(empty)).toBe(empty);
  });
});

describe("songEndBeat", () => {
  it("is the bar line after the last clip, in quarter notes", () => {
    expect(songEndBeat(projectEndingAt(17))).toBe(20);
    const inSixEight = { ...projectEndingAt(4), timeSignature: { beatsPerBar: 6, beatUnit: 8 } };
    expect(songEndBeat(inSixEight)).toBe(6);
  });
});

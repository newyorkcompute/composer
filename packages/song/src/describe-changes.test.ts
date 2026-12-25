import { describe, expect, it } from "vitest";

import { DEMO_PROJECT } from "./demo";
import { describeProjectChanges } from "./describe-changes";
import type { AudioClip, Project } from "./types";

const track = { ...DEMO_PROJECT.tracks[0]!, kind: "audio" };
const clip: AudioClip = {
  id: "clip",
  trackId: track.id,
  name: "Loop",
  startBeat: 0,
  durationBeats: 8,
  assetPath: "assets/loop.wav",
  sourceOffsetBeats: 0,
  gain: 1,
  fadeInBeats: 0,
  fadeOutBeats: 0,
  fadeInOffsetBeats: 0,
  fadeOutOffsetBeats: 0,
  fadeOutAnchorBeats: 0,
  locked: false,
};
const song = (changes: Partial<AudioClip>) =>
  ({ ...DEMO_PROJECT, tracks: [{ ...track, clips: [{ ...clip, ...changes }] }] }) as Project;

describe("describeProjectChanges", () => {
  it("names changes to the sound of a clip", () => {
    const after = song({ gain: 0.5, pitchSemitones: 2, reversedFromBeats: 8, fadeInBeats: 1 });
    expect(describeProjectChanges(song({}), after)).toEqual([
      "“Loop”: volume 0.0 dB → −6.0 dB",
      "“Loop”: pitch 0 st → +2 st",
      "“Loop”: reversed",
      "“Loop”: fades changed",
    ]);
  });

  it("never leaves out a clip that changed", () => {
    expect(describeProjectChanges(song({}), song({ sourceOffsetBeats: 1 }))).toEqual([
      "“Loop”: edited",
    ]);
    expect(describeProjectChanges(song({}), song({}))).toEqual([]);
  });
});

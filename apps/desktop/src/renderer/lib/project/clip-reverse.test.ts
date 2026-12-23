import { describe, expect, it } from "vitest";
import { createProjectFile, parseProjectFile } from "@composer/desktop/shared/project-file";
import { splitAudioClipAtBeat } from "@/lib/editor/clip-edit";
import {
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  DEMO_PROJECT,
  forwardSourceOffsetBeats,
  reverseAudioClip,
  type AudioClip,
} from "@/lib/project";

const FILE_BEATS = 16;
const clip: AudioClip = {
  id: "clip",
  trackId: "track",
  name: "Loop",
  startBeat: 4,
  durationBeats: 8,
  assetPath: "assets/loop.wav",
  locked: false,
  ...DEFAULT_AUDIO_CLIP_FIELDS,
  sourceOffsetBeats: 2,
};

describe("reverseAudioClip", () => {
  it("plays the same part of the file from its end", () => {
    const reversed = reverseAudioClip(clip, FILE_BEATS);
    // Beats 2 to 10 of the file, so 6 beats back from its end.
    expect(reversed).toMatchObject({
      startBeat: 4,
      durationBeats: 8,
      reversedFromBeats: 16,
      sourceOffsetBeats: 6,
    });
    expect(forwardSourceOffsetBeats(reversed)).toBe(2);
  });

  it("restores the clip when reversed twice", () => {
    expect(reverseAudioClip(reverseAudioClip(clip, FILE_BEATS), FILE_BEATS)).toEqual(clip);
  });

  it("reverses one pass of a loop", () => {
    const loop = { ...clip, sourceOffsetBeats: 0, loopLengthBeats: 4 };
    expect(reverseAudioClip(loop, 4)).toMatchObject({
      sourceOffsetBeats: 0,
      reversedFromBeats: 4,
      loopLengthBeats: 4,
    });
  });

  it("starts with the silence of a clip that outlasts its file", () => {
    expect(reverseAudioClip(clip, 6)).toMatchObject({
      sourceOffsetBeats: 0,
      reversedFromBeats: 10,
    });
  });

  it("splits like any other clip", () => {
    const split = splitAudioClipAtBeat(reverseAudioClip(clip, FILE_BEATS), 7)!;
    expect(forwardSourceOffsetBeats(split.left)).toBe(7);
    expect(forwardSourceOffsetBeats(split.right)).toBe(2);
  });

  it("is saved with the project", () => {
    const reversed = { ...reverseAudioClip(clip, FILE_BEATS), pitchSemitones: -3 };
    const project = {
      ...DEMO_PROJECT,
      tracks: [{ ...createEmptyAudioTrack("Audio"), id: "track", clips: [reversed] }],
    };
    const file = JSON.parse(JSON.stringify(createProjectFile(project)));
    expect(parseProjectFile(file).project.tracks[0]!.clips[0]).toMatchObject({
      reversedFromBeats: 16,
      pitchSemitones: -3,
    });
  });
});

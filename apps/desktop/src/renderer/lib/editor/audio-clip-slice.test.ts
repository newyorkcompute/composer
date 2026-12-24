import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  reverseAudioClip,
  type AudioClip,
} from "@composer/song";

const { decodeMono, detectHits } = vi.hoisted(() => ({
  decodeMono: vi.fn(),
  detectHits: vi.fn(),
}));
vi.mock("@/lib/audio/decode-mono", () => ({ decodeMono }));
vi.mock("@composer/listen/detect-hits", () => ({ detectHits }));

import {
  buildSlicePatches,
  gridCutBeats,
  hitCutBeats,
  sliceAudioClip,
} from "./audio-clip-slice";

const TEMPO = 120;
const SAMPLE_RATE = 1000;
const clip: AudioClip = {
  id: "clip",
  trackId: "track",
  name: "Loop",
  startBeat: 8,
  durationBeats: 4,
  assetPath: "assets/loop.wav",
  locked: false,
  ...DEFAULT_AUDIO_CLIP_FIELDS,
  sourceOffsetBeats: 1,
};
const spans = (slices: readonly AudioClip[]) =>
  slices.map(({ startBeat, durationBeats, sourceOffsetBeats }) => [
    startBeat,
    durationBeats,
    sourceOffsetBeats,
  ]);

describe("sliceAudioClip", () => {
  it("leaves every slice where it was, playing what it played", () => {
    const slices = sliceAudioClip(clip, [9, 11], TEMPO);
    expect(spans(slices)).toEqual([
      [8, 1, 1],
      [9, 2, 2],
      [11, 1, 4],
    ]);
    expect(new Set(slices.map(({ id }) => id)).size).toBe(3);
  });

  it("skips cuts that would leave a fragment", () => {
    expect(sliceAudioClip(clip, [8.01, 10, 10.01, 11.99], TEMPO)).toHaveLength(2);
  });

  it("slices every pass of a loop", () => {
    const loop = { ...clip, durationBeats: 8, loopLengthBeats: 4, sourceOffsetBeats: 0 };
    expect(spans(sliceAudioClip(loop, [12, 10, 14], TEMPO))).toEqual([
      [8, 2, 0],
      [10, 2, 2],
      [12, 2, 0],
      [14, 2, 2],
    ]);
  });
});

describe("gridCutBeats", () => {
  it("follows the timeline, not the clip", () => {
    expect(gridCutBeats({ ...clip, startBeat: 7.5 }, 1)).toEqual([8, 9, 10, 11]);
    expect(gridCutBeats(clip, 4)).toEqual([]);
  });
});

describe("hitCutBeats", () => {
  beforeEach(() => {
    decodeMono.mockResolvedValue({
      mono: Float32Array.from({ length: 4000 }, (_, i) => i),
      sampleRate: SAMPLE_RATE,
    });
    // Half a second is one beat.
    detectHits.mockReturnValue([0.5]);
  });

  it("looks only at the part of the file the clip plays", async () => {
    expect(await hitCutBeats(clip, TEMPO)).toEqual([9]);
    const played = detectHits.mock.calls.at(-1)![0] as Float32Array;
    expect([played[0], played.length]).toEqual([500, 2000]);
  });

  it("finds the same hits from the other side in a reversed clip", async () => {
    expect(await hitCutBeats(reverseAudioClip(clip, 8), TEMPO)).toEqual([11]);
    const played = detectHits.mock.calls.at(-1)![0] as Float32Array;
    expect([played[0], played.length]).toEqual([500, 2000]);
  });

  it("repeats them on each pass of a loop, after the loop points", async () => {
    const loop = { ...clip, durationBeats: 4, loopLengthBeats: 2 };
    expect(await hitCutBeats(loop, TEMPO)).toEqual([10, 9, 11]);
  });

  it("does not cut a loop without hits", async () => {
    detectHits.mockReturnValue([]);
    const loop = { ...clip, durationBeats: 4, loopLengthBeats: 2 };
    expect(await hitCutBeats(loop, TEMPO)).toEqual([]);
  });
});

describe("buildSlicePatches", () => {
  const track = { ...createEmptyAudioTrack("Audio"), id: "track", clips: [clip] };

  it("makes one edit that keeps the first slice's id", () => {
    const result = buildSlicePatches([{ track, clip, cutBeats: [9, 10] }], TEMPO);
    expect(result).toMatchObject({
      ok: true,
      firstClipId: "clip",
      patches: [
        { type: "replaceAudioClip", clipId: "clip" },
        { type: "addAudioClip" },
        { type: "addAudioClip" },
      ],
    });
  });

  it("explains why nothing was sliced", () => {
    expect(buildSlicePatches([{ track, clip, cutBeats: [] }], TEMPO)).toEqual({
      ok: false,
      reason: "no-cuts",
    });
    const cutBeats = Array.from({ length: 1024 }, (_, index) => 8 + index / 256);
    expect(buildSlicePatches([{ track, clip, cutBeats }], TEMPO)).toEqual({
      ok: false,
      reason: "too-many-clips",
    });
  });
});

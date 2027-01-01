import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addClipTake,
  DEFAULT_AUDIO_CLIP_FIELDS,
  playTakeBetween,
  reverseAudioClip,
  selectClipTake,
  type AudioClip,
} from "@composer/song";

const { decodeMono, hearNotes, hitCutBeats } = vi.hoisted(() => ({
  decodeMono: vi.fn(),
  hearNotes: vi.fn(),
  hitCutBeats: vi.fn(),
}));
vi.mock("@/lib/audio/decode-mono", () => ({ decodeMono }));
vi.mock("@/lib/audio/hear-notes", () => ({ hearNotes }));
vi.mock("./audio-clip-slice", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./audio-clip-slice")>()),
  hitCutBeats,
}));

import { clipOnKeysTrack, clipsOnPadsTrack } from "./sampler-tracks";

const TEMPO = 120;
const clip: AudioClip = {
  id: "clip",
  trackId: "track",
  name: "Vox",
  startBeat: 8,
  durationBeats: 4,
  assetPath: "assets/vox.wav",
  locked: false,
  ...DEFAULT_AUDIO_CLIP_FIELDS,
  sourceOffsetBeats: 1,
};

describe("clipOnKeysTrack", () => {
  beforeEach(() => {
    decodeMono.mockResolvedValue({ mono: new Float32Array(100_000), sampleRate: 16_000 });
    hearNotes.mockResolvedValue([
      { startSeconds: 0, endSeconds: 0.2, pitch: 50 },
      { startSeconds: 0.2, endSeconds: 1, pitch: 57 },
    ]);
  });

  it("puts the part the clip plays on its longest note, and replays the clip", async () => {
    const track = await clipOnKeysTrack({ ...clip, pitchSemitones: 2 }, TEMPO);
    expect(track).toMatchObject({
      name: "Vox keys",
      samples: [{ pitch: 57, part: { startSeconds: 0.5, endSeconds: 2.5 } }],
      clips: [{ startBeat: 8, durationBeats: 4, notes: [{ pitch: 59, startBeat: 8 }] }],
    });
  });

  it("plays a sound without a clear note as it is on middle C", async () => {
    hearNotes.mockResolvedValue([]);
    const track = await clipOnKeysTrack({ ...clip, pitchSemitones: 2 }, TEMPO);
    expect(track.samples).toMatchObject([{ pitch: 58 }]);
    expect(track.clips[0]!.notes).toMatchObject([{ pitch: 60 }]);
  });

  it("fails for a file it can't read", async () => {
    decodeMono.mockRejectedValue(new Error("gone"));
    await expect(clipOnKeysTrack(clip, TEMPO)).rejects.toThrow("gone");
  });

  it("keeps a reversed clip reversed", async () => {
    const track = await clipOnKeysTrack(reverseAudioClip(clip, 8), TEMPO);
    expect(track.samples).toMatchObject([
      { part: { startSeconds: 0.5, endSeconds: 2.5, isReversed: true } },
    ]);
  });
});

describe("clipsOnPadsTrack", () => {
  it("leaves out a slice where the chosen take has no sound", async () => {
    const late = addClipTake(clip, { assetPath: "assets/late.wav", gain: 1, shiftBeats: -3 });
    const combined = playTakeBetween(selectClipTake(late, 1), { number: 2, startBeat: 0, endBeat: 1 });
    hitCutBeats.mockResolvedValueOnce([9]);
    const track = await clipsOnPadsTrack([combined], TEMPO);
    expect(track.clips[0]!.notes).toMatchObject([{ startBeat: 9 }]);
    await expect(clipOnKeysTrack({ ...combined, durationBeats: 1 }, TEMPO)).rejects.toThrow("no sound");
  });

  it("gives every hit a pad, from the lowest up, and replays them in time", async () => {
    hitCutBeats.mockResolvedValueOnce([9, 10]).mockResolvedValueOnce([]);
    const other = { ...clip, id: "other", name: "Snap", startBeat: 4, assetPath: "assets/snap.wav" };
    const track = await clipsOnPadsTrack([clip, other], TEMPO);
    expect(track.instrumentId).toBe("drum-kit");
    expect(track.samples!.map(({ name, pitch }) => [name, pitch])).toEqual([
      ["1 Snap", 36],
      ["2 Vox", 37],
      ["3 Vox", 38],
      ["4 Vox", 39],
    ]);
    expect(track.clips[0]!.notes.map(({ pitch, startBeat }) => [pitch, startBeat])).toEqual([
      [36, 4],
      [37, 8],
      [38, 9],
      [39, 10],
    ]);
  });

  it("uses the same pads on every pass of a loop", async () => {
    hitCutBeats.mockResolvedValue([10, 9, 11]);
    const track = await clipsOnPadsTrack([{ ...clip, loopLengthBeats: 2 }], TEMPO);
    expect(track.clips[0]!.notes.map(({ pitch }) => pitch)).toEqual([36, 37, 36, 37]);
    expect(track.samples).toHaveLength(2);
  });
});

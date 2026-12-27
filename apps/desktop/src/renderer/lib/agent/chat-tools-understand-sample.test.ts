import { describe, expect, it, vi } from "vitest";
import {
  createEmptyAudioTrack,
  createInitialStore,
  DEFAULT_AUDIO_CLIP_FIELDS,
  DEMO_PROJECT,
  projectReducer,
} from "@composer/song";
import type { SampleProfile } from "@composer/song/sample-profile";
import type { ListenResult } from "@/lib/sample-profile/listen-to-sample";
import { runUnderstandSample } from "./chat-tools-understand-sample";

const heard: SampleProfile = {
  assetPath: "assets/loop.wav",
  startSeconds: 0,
  endSeconds: 4,
  fileSeconds: 4,
  tempo: { bpm: 120, confidence: 0.9 },
  key: { root: "C", scale: "major", confidence: 0.8 },
  chords: [
    { root: "C", quality: "major", startSeconds: 0, endSeconds: 2, confidence: 0.9 },
    { root: "A", quality: "minor", startSeconds: 2, endSeconds: 4, confidence: 0.6 },
  ],
  bass: [{ pitch: 36, startSeconds: 0, endSeconds: 1 }],
  drums: [0, 2].map((seconds) => ({ drum: "kick" as const, seconds })),
};

function setUp(result: ListenResult = { profile: heard }) {
  const track = createEmptyAudioTrack("Audio");
  const clip = {
    id: "loop",
    trackId: track.id,
    name: "Loop",
    startBeat: 0,
    durationBeats: 8,
    assetPath: heard.assetPath,
    locked: false,
    ...DEFAULT_AUDIO_CLIP_FIELDS,
  };
  let store = createInitialStore({
    ...DEMO_PROJECT,
    tempo: 120,
    tracks: [{ ...track, clips: [clip] }],
    selection: { ...DEMO_PROJECT.selection, clipIds: [clip.id] },
  });
  let generation = 1;
  const listen = vi.fn(async () => result);
  return {
    listen,
    openAnotherSong: () => (generation += 1),
    savedProfile: () => {
      const [saved] = store.committed.tracks[0]!.clips;
      return saved && "sampleProfile" in saved ? saved.sampleProfile : undefined;
    },
    run: (input: Parameters<typeof runUnderstandSample>[0] = {}) =>
      runUnderstandSample(
        input,
        {
          getStore: () => store,
          dispatch: (action) => {
            store = projectReducer(store, action);
          },
          getProjectGeneration: () => generation,
        },
        listen,
      ),
  };
}

describe("runUnderstandSample", () => {
  it("listens once, then answers from the song", async () => {
    const { run, listen, savedProfile } = setUp();
    const first = await run();
    expect(first).toMatchObject({
      ok: true,
      recordedTempo: { bpm: 120, confidence: 0.9 },
      key: { name: "C major", confidence: 0.8 },
      bars: [
        { bar: 1, chords: "C (0.90)", bass: "C2@1:2" },
        { bar: 2, chords: "Am (0.60)" },
      ],
      drums: [{ bars: "1–2", kick: "x..............." }],
    });
    expect(savedProfile()).toEqual(heard);
    expect(await run()).toEqual(first);
    expect(listen).toHaveBeenCalledOnce();
  });

  it("saves the user's corrections and keeps them when it listens again", async () => {
    const { run, listen } = setUp();
    const corrections = {
      key: { root: "A", scale: "minor" },
      chords: [{ bar: 2, beat: 3, chord: "F" }],
    } as const;
    const expected = {
      key: { name: "A minor", correctedByUser: true },
      bars: [{ chords: "C (0.90)" }, { chords: "Am (0.60), F from beat 3 (1.00)" }],
    };
    expect(await run({ corrections: { ...corrections, chords: [...corrections.chords] } })).toMatchObject(
      expected,
    );
    expect(await run({ listenAgain: true })).toMatchObject(expected);
    expect(listen).toHaveBeenCalledTimes(2);
  });

  it("says when a correction is for a bar the clip does not play", async () => {
    const { run } = setUp();
    const result = await run({ corrections: { chords: [{ bar: 9, chord: "none" }] } });
    expect(result.notCorrected).toMatch(/1 chord/);
  });

  it("keeps the harmony when the stems failed, and tries them again next time", async () => {
    const { bass: _bass, drums: _drums, ...harmony } = heard;
    const { run, listen } = setUp({ profile: harmony, problem: "No model." });
    expect(await run()).toMatchObject({
      ok: true,
      problem: "No model.",
      bass: "not heard yet",
      drums: "not heard yet",
    });
    await run();
    expect(listen).toHaveBeenCalledTimes(2);
  });

  it("warns when the sample's tempo is not the one it plays at", async () => {
    const { run } = setUp({ profile: { ...heard, tempo: { bpm: 93, confidence: 0.9 } } });
    expect((await run()).note).toMatch(/does not match the speed/);
  });

  it("changes nothing when another song was opened meanwhile", async () => {
    const { run, listen, openAnotherSong, savedProfile } = setUp();
    listen.mockImplementation(async () => {
      openAnotherSong();
      return { profile: heard };
    });
    expect((await run()).status).toBe("cancelled");
    expect(savedProfile()).toBeUndefined();
  });
});

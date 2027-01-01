import { beforeEach, describe, expect, it, vi } from "vitest";
import { UNAVAILABLE_BEAT_DETECTION_EVIDENCE } from "@composer/song/audio-clip-alignment";
import {
  clipTakes,
  playTakeBetween,
  takeSpans,
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  DEMO_PROJECT,
  type AudioClip,
  type Project,
} from "@composer/song";
import { resolveProject } from "@composer/song/helpers";
import { createInitialStore, projectReducer } from "@composer/song/store";
import type { MatchTakeGainInput } from "@/lib/music/match-take-gain";
import { executeChatTool } from "./chat-tools";

const { invokeMusicGenerate, decodeAssetChannels, runWorker } = vi.hoisted(() => ({
  invokeMusicGenerate: vi.fn(),
  decodeAssetChannels: vi.fn(),
  runWorker: vi.fn(),
}));
vi.mock("@/lib/music/music-ipc", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/music/music-ipc")>()),
  invokeMusicGenerate,
}));
vi.mock("@/lib/editor/drop-import-audio", () => ({
  loadAudioDurationBeats: async () => 60,
}));
vi.mock("@/lib/music/generated-audio-beat-detection", () => ({
  detectGeneratedAudioBeatEvidence: async () => UNAVAILABLE_BEAT_DETECTION_EVIDENCE,
}));
vi.mock("@/lib/music/decode-asset-channels", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/music/decode-asset-channels")>()),
  decodeAssetChannels,
}));
vi.mock("@/lib/music/run-worker", () => ({ runWorker }));

const track = createEmptyAudioTrack("Pad");
const clip: AudioClip = {
  id: "clip-pad",
  trackId: track.id,
  name: "Pad",
  startBeat: 8,
  durationBeats: 8,
  assetPath: "assets/pad.mp3",
  locked: false,
  ...DEFAULT_AUDIO_CLIP_FIELDS,
  sourceOffsetBeats: 4,
};
/** 120 BPM, so the clip is 4 seconds long and starts 2 seconds into its file. */
const project: Project = {
  ...DEMO_PROJECT,
  tempo: 120,
  lengthBars: 16,
  selection: { ...DEMO_PROJECT.selection, clipIds: [clip.id] },
  tracks: [{ ...track, clips: [clip] }],
};

function setup(start = project) {
  let store = createInitialStore(start);
  const dispatch = vi.fn((action: Parameters<typeof projectReducer>[1]) => {
    store = projectReducer(store, action);
  });
  return {
    dispatch,
    run: (tool: string, input: Record<string, unknown>) =>
      executeChatTool(tool, input, {
        getStore: () => store,
        dispatch,
        getProjectGeneration: () => 0,
      }),
    store: () => store,
    clips: () =>
      resolveProject(store).tracks.flatMap((each) =>
        each.kind === "audio" ? each.clips : [],
      ),
  };
}

const deleteStagedAsset = vi.fn(async () => undefined);
const tryAgain = { prompt: "a warm pad", newTakeOfClipId: clip.id };

beforeEach(() => {
  vi.clearAllMocks();
  let count = 0;
  invokeMusicGenerate.mockImplementation(async () => {
    count += 1;
    return {
      name: `lyria-${count}.mp3`,
      assetPath: `assets/lyria-${count}.mp3`,
      url: `composer-asset://lyria-${count}.mp3`,
      generationSuccess: {
        clientRequestId: "00000000-0000-4000-8000-000000000001",
        generationMode: "prompt",
        provider: "lyria",
        modelId: "lyria-4",
        providerSongId: `interaction-${count}`,
      },
    };
  });
  decodeAssetChannels.mockResolvedValue([new Float32Array(48_000 * 10)]);
  runWorker.mockResolvedValue(0.5);
  vi.stubGlobal("Worker", class {});
  vi.stubGlobal("window", {
    composer: {
      settings: { getMusicProvider: async () => ({ activeProviderId: "lyria" }) },
      files: { deleteStagedAsset },
    },
  });
});

describe("generateAudio with newTakeOfClipId", () => {
  it("adds a take in the clip's place, matched to what it plays", async () => {
    const editor = setup();
    const result = await editor.run("generateAudio", tryAgain);

    expect(result).toMatchObject({
      status: "audio-generated",
      clipId: clip.id,
      takeNumber: 2,
      takeCount: 2,
    });
    expect(invokeMusicGenerate.mock.calls[0]![0].musicLengthMs).toBe(4_000);
    expect(editor.clips()).toMatchObject([
      {
        startBeat: 8,
        durationBeats: 8,
        assetPath: "assets/lyria-1.mp3",
        sourceOffsetBeats: 0,
        take: { gain: 0.5 },
        generationMetadata: { providerSongId: "interaction-1" },
      },
    ]);
    const measured = runWorker.mock.calls[0]![1] as MatchTakeGainInput;
    expect(measured.reference[0]).toHaveLength(4 * 48_000);
    expect(measured.take[0]).toHaveLength(4 * 48_000);
    // One undo step brings the clip back.
    editor.dispatch({ type: "UNDO" });
    expect(editor.clips()).toEqual([clip]);
  });

  it("keeps the parts that were chosen of several takes, and says that the new one isn't heard", async () => {
    const editor = setup();
    await editor.run("generateAudio", tryAgain);
    const combined = playTakeBetween(editor.clips()[0]!, { number: 1, startBeat: 0, endBeat: 4 });
    editor.dispatch({
      type: "COMMIT_PATCHES",
      patches: [
        { type: "replaceAudioClip", trackId: track.id, clipId: clip.id, clip: combined },
      ],
    });
    const result = await editor.run("generateAudio", tryAgain);
    expect(result).toMatchObject({ takeNumber: 3, takeCount: 3 });
    expect(result).toHaveProperty("note", expect.stringContaining("not heard yet"));
    expect(takeSpans(editor.clips()[0]!)).toEqual(takeSpans(combined));
  });

  it("lines up a clip that starts in the middle of a bar", async () => {
    const editor = setup({
      ...project,
      tracks: [{ ...track, clips: [{ ...clip, startBeat: 10 }] }],
    });
    await editor.run("generateAudio", tryAgain);
    // Bars 3–5 were made, and the clip starts two beats into them.
    expect(invokeMusicGenerate.mock.calls[0]![0].musicLengthMs).toBe(6_000);
    expect(editor.clips()[0]).toMatchObject({ startBeat: 10, sourceOffsetBeats: 2 });
  });

  it("keeps a paid take when the one it came from is removed meanwhile", async () => {
    const editor = setup();
    await editor.run("generateAudio", tryAgain);
    runWorker.mockImplementation(async () => {
      editor.dispatch({
        type: "REMOVE_CLIP_TAKES",
        clipId: clip.id,
        takeNumbers: [2],
      });
      return 1;
    });
    await editor.run("generateAudio", tryAgain);
    expect(clipTakes(editor.clips()[0]!).map(({ assetPath }) => assetPath)).toEqual([
      "assets/pad.mp3",
      "assets/lyria-2.mp3",
    ]);
    expect(deleteStagedAsset).not.toHaveBeenCalled();
  });

  it("stacks several takes asked for in one message", async () => {
    const editor = setup();
    await editor.run("generateAudio", tryAgain);
    await editor.run("generateAudio", tryAgain);
    expect(clipTakes(editor.clips()[0]!).map(({ assetPath }) => assetPath)).toEqual([
      "assets/pad.mp3",
      "assets/lyria-1.mp3",
      "assets/lyria-2.mp3",
    ]);
  });

  it("adds to a clip made earlier in the same message", async () => {
    const editor = setup();
    await editor.run("generateAudio", {
      prompt: "a lead",
      barRange: { startBar: 4, endBar: 6 },
    });
    const made = editor.clips().find(({ id }) => id !== clip.id)!;

    await editor.run("generateAudio", { ...tryAgain, newTakeOfClipId: made.id });

    editor.dispatch({ type: "APPLY_PREVIEW" });
    expect(clipTakes(editor.clips().find(({ id }) => id === made.id)!)).toHaveLength(2);
  });

  it("still adds the paid take when its loudness cannot be measured", async () => {
    decodeAssetChannels.mockRejectedValue(new Error("cannot decode"));
    const editor = setup();
    await editor.run("generateAudio", tryAgain);
    expect(editor.clips()[0]!.take).toMatchObject({ number: 2, gain: 1 });
  });

  it("says so when the clip is deleted meanwhile", async () => {
    const editor = setup();
    runWorker.mockImplementation(async () => {
      editor.dispatch({
        type: "COMMIT_PATCHES",
        patches: [{ type: "removeAudioClip", trackId: track.id, clipId: clip.id }],
      });
      return 1;
    });
    const result = await editor.run("generateAudio", tryAgain);
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("billed") });
    expect(deleteStagedAsset).toHaveBeenCalled();
  });

  it("tells the assistant how to make a new clip instead", async () => {
    const result = await setup().run("generateAudio", {
      ...tryAgain,
      newTakeOfClipId: "rejected-midi-clip",
    });
    expect(result.error).toContain("without newTakeOfClipId");
  });

  it.each([
    ["missing", { newTakeOfClipId: "nope" }, project],
    ["locked", {}, { ...project, tracks: [{ ...track, clips: [{ ...clip, locked: true }] }] }],
  ])("does not pay for a %s clip", async (_case, input, start) => {
    const result = await setup(start).run("generateAudio", { ...tryAgain, ...input });
    expect(result).toMatchObject({ ok: false });
    expect(invokeMusicGenerate).not.toHaveBeenCalled();
  });

  it("still redoes a clip that fills the provider's limit but ends mid-bar", async () => {
    vi.stubGlobal("window", {
      composer: {
        settings: { getMusicProvider: async () => ({ activeProviderId: "lyria" }) },
        files: { deleteStagedAsset },
      },
    });
    // Five minutes is 131.25 bars at 105 BPM.
    const fullClip: AudioClip = { ...clip, startBeat: 0, durationBeats: 525 };
    await setup({
      ...project,
      tempo: 105,
      lengthBars: 200,
      tracks: [{ ...track, clips: [fullClip] }],
    }).run("generateAudio", tryAgain);

    expect(invokeMusicGenerate.mock.calls[0]![0]).toMatchObject({
      musicLengthMs: 300_000,
    });
  });

  it("keeps a take matched to the clip length even when songLengthSeconds is longer", async () => {
    const editor = setup();
    await editor.run("generateAudio", {
      ...tryAgain,
      songLengthSeconds: 180,
    });

    expect(invokeMusicGenerate.mock.calls[0]![0]).toMatchObject({
      musicLengthMs: 4_000,
    });
  });

  it("refuses a Lyria take that exceeds the five-minute limit", async () => {
    const longClip: AudioClip = { ...clip, startBeat: 0, durationBeats: 640 };
    const result = await setup({
      ...project,
      lengthBars: 200,
      tracks: [{ ...track, clips: [longClip] }],
    }).run("generateAudio", tryAgain);

    expect(result).toMatchObject({
      ok: false,
      error: expect.stringContaining("300 seconds"),
    });
    expect(invokeMusicGenerate).not.toHaveBeenCalled();
  });
});

describe("switchTake", () => {
  it("plays an earlier take of the selected clip", async () => {
    const editor = setup();
    await editor.run("generateAudio", tryAgain);
    expect(await editor.run("switchTake", { takeNumber: 1 })).toMatchObject({ ok: true });
    expect(editor.clips()[0]).toMatchObject({
      assetPath: "assets/pad.mp3",
      sourceOffsetBeats: 4,
    });
  });

  it("lists the takes when the number is wrong", async () => {
    expect(await setup().run("switchTake", { takeNumber: 3 })).toMatchObject({
      ok: false,
      error: expect.stringContaining("Its takes are 1."),
    });
  });
});

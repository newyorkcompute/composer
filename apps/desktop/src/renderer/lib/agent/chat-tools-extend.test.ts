import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  type AudioClip,
  type Project,
} from "@composer/song";
import { EMPTY_PROJECT } from "@composer/song/empty";
import { createInitialStore, projectReducer } from "@composer/song/store";
import type { ProjectStore } from "@composer/song";
import { executeChatTool } from "@/lib/agent/chat-tools";
import { LYRIA_SAMPLE_RATE } from "@/lib/music/decode-asset-channels";
import type { JoinExtensionInput } from "@/lib/music/join-extension";
import type { JoinedExtensionFile } from "@/lib/music/join-extension.worker";

const { decodeAssetChannels, invokeMusicExtend, runWorker } = vi.hoisted(() => ({
  decodeAssetChannels: vi.fn(),
  invokeMusicExtend: vi.fn(),
  runWorker: vi.fn(),
}));

vi.mock("@/lib/music/decode-asset-channels", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  decodeAssetChannels,
  decodeChannels: async () => [new Float32Array(8)],
}));
vi.mock("@/lib/music/run-worker", () => ({ runWorker }));
vi.mock("@/lib/music/music-ipc", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  invokeMusicExtend,
}));

const BAR_SAMPLES = 2 * LYRIA_SAMPLE_RATE;

/** At 120 BPM, a bar is 2 seconds. */
function clip(id: string, startBar: number, bars: number, overrides: Partial<AudioClip> = {}): AudioClip {
  return {
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    id,
    trackId: "song",
    name: id,
    startBeat: startBar * 4,
    durationBeats: bars * 4,
    assetPath: `assets/${id}.wav`,
    locked: false,
    ...overrides,
  };
}

function setUp(clips: AudioClip[], overrides: Partial<Project> = {}) {
  const track = (id: string, trackClips: AudioClip[]) => ({
    ...createEmptyAudioTrack(id),
    id,
    clips: trackClips,
  });
  let store: ProjectStore = createInitialStore({
    ...EMPTY_PROJECT,
    tempo: 120,
    lengthBars: 32,
    tracks: [track("song", clips), track("other", [clip("pad", 0, 32, { trackId: "other" })])],
    selection: { ...EMPTY_PROJECT.selection, clipIds: [clips[0]!.id] },
    ...overrides,
  });
  const dispatch = vi.fn((action) => {
    store = projectReducer(store, action);
  });
  const deps = { getStore: () => store, dispatch, getProjectGeneration: () => 0 };
  return {
    deps,
    run: (input: object) =>
      executeChatTool("extendAudioClip", { prompt: "more", lengthBars: 4, ...input }, deps),
    clips: (index = 0) =>
      (store.committed.tracks[index]!.clips as AudioClip[])
        .map(({ name, startBeat, durationBeats }) => [name, startBeat / 4, durationBeats / 4])
        .sort((a, b) => Number(a[1]) - Number(b[1])),
    dispatch,
  };
}

/** What the worker found, with the audio left out. */
function found(joined: Partial<JoinedExtensionFile>) {
  runWorker.mockImplementation(async (_worker: unknown, input: JoinExtensionInput) => ({
    wav: new Uint8Array([1]),
    start: Math.round(input.at),
    length: input.bars * BAR_SAMPLES,
    bars: input.bars,
    replacedBars: 0,
    gain: 1,
    joinConfirmed: true,
    ...joined,
  }));
}

describe("extendAudioClip", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    decodeAssetChannels.mockResolvedValue([new Float32Array(32 * BAR_SAMPLES)]);
    invokeMusicExtend.mockResolvedValue({
      name: "lyria-extend.wav",
      assetPath: "assets/raw.wav",
      url: "composer-asset://raw.wav",
      generationSuccess: {
        clientRequestId: "00000000-0000-4000-8000-000000000001",
        generationMode: "inpaint",
        provider: "lyria",
        modelId: "lyria-4",
        providerSongId: "longer",
      },
    });
    found({});
    vi.stubGlobal("Worker", class {});
    vi.stubGlobal("fetch", async () => new Response(new Uint8Array(1)));
    globalThis.window = {
      composer: {
        files: {
          deleteStagedAsset: vi.fn().mockResolvedValue(undefined),
          importAudioData: vi.fn().mockResolvedValue({
            name: "longer.wav",
            assetPath: "assets/longer.wav",
            url: "composer-asset://longer.wav",
          }),
        },
      },
    } as unknown as Window & typeof globalThis;
  });

  it("carries on after the clip without moving anything", async () => {
    const song = setUp([clip("verse", 0, 8, { fadeOutBeats: 4 })]);
    const result = await song.run({ place: "end" });
    expect(result).toMatchObject({
      addedBars: 4,
      barRange: { startBar: 8, endBar: 12 },
      restOfSongMovedLater: false,
      madeWith: "Google Lyria · about $0.10",
    });
    expect(song.clips()).toEqual([["verse", 0, 8], ["verse", 8, 4]]);
    expect(song.clips(1)).toEqual([["pad", 0, 32]]);
    const [old, added] = song.deps.getStore().committed.tracks[0]!.clips as AudioClip[];
    expect([old!.fadeOutBeats, added!.fadeOutBeats]).toEqual([0, 4]);
    expect(added).toMatchObject({
      sourceOffsetBeats: 32,
      generationMetadata: { providerSongId: "longer" },
    });
    expect(song.deps.getStore().committed.selection.clipIds).toEqual([added!.id]);
  });

  it("replaces the last bars when the old ending gave way", async () => {
    found({ replacedBars: 2, length: 6 * BAR_SAMPLES });
    // The song rings out into its last bar.
    const song = setUp([clip("song", 0, 8.4)]);
    const result = await song.run({ place: "end" });
    expect(result).toMatchObject({ replacedEndingBars: 2, barRange: { startBar: 8, endBar: 12 } });
    expect(song.clips()).toEqual([["song", 0, 6], ["song", 6, 6]]);
  });

  it("opens the whole song up for an intro, and one undo takes it back", async () => {
    found({ start: 0 });
    const song = setUp([clip("song", 0, 8), clip("outro", 8, 4)]);
    const before = song.deps.getStore().committed;
    await song.run({ place: "start", sectionName: "Intro" });
    expect(song.clips()).toEqual([["Intro", 0, 4], ["song", 4, 8], ["outro", 12, 4]]);
    expect(song.clips(1)).toEqual([["pad", 4, 32]]);
    const { committed } = song.deps.getStore();
    expect(committed.lengthBars).toBe(36);
    expect(committed.sections).toMatchObject([{ name: "Intro", startBar: 0, endBar: 4 }]);
    song.deps.dispatch({ type: "UNDO" });
    expect(song.deps.getStore().committed).toMatchObject({
      lengthBars: 32,
      tracks: before.tracks,
      sections: [],
    });
  });

  it("uses empty bars before the clip for an intro", async () => {
    const song = setUp([clip("song", 6, 8)]);
    expect(await song.run({ place: "start" })).toMatchObject({ restOfSongMovedLater: false });
    expect(song.clips()).toEqual([["song", 2, 4], ["song", 6, 8]]);
  });

  it("inserts a section inside the clip, over fewer bars if fewer were written", async () => {
    found({ bars: 3, length: 3 * BAR_SAMPLES });
    const song = setUp([clip("song", 0, 8)]);
    const result = await song.run({ place: "middle", atBar: 5, sectionName: "Breakdown" });
    expect(invokeMusicExtend.mock.calls[0]![0]).toMatchObject({ place: "middle", atMs: 10_000 });
    expect(result).toMatchObject({ addedBars: 3, requestedBars: 4, restOfSongMovedLater: true });
    expect(song.clips()).toEqual([["song", 0, 5], ["Breakdown", 5, 3], ["song", 8, 3]]);
    expect(song.clips(1)).toEqual([["pad", 0, 5], ["pad", 8, 27]]);
  });

  it("continues a loop from the end of its last pass", async () => {
    const song = setUp([clip("loop", 0, 8, { loopLengthBeats: 8, sourceOffsetBeats: 4 })]);
    await song.run({ place: "end" });
    expect(invokeMusicExtend.mock.calls[0]![0].atMs).toBe(6_000);
    expect(runWorker.mock.calls[0]![1].maxReplacedBars).toBe(0);
  });

  it("follows a clip that was moved meanwhile, but not one that was trimmed", async () => {
    const song = setUp([clip("song", 0, 8)]);
    const reply = await invokeMusicExtend();
    const editDuring = (edit: Partial<AudioClip>) =>
      invokeMusicExtend.mockImplementationOnce(async () => {
        const current = song.deps.getStore().committed.tracks[0]!.clips[0] as AudioClip;
        song.deps.dispatch({
          type: "COMMIT_PATCHES",
          patches: [{ type: "replaceAudioClip", trackId: "song", clipId: "song", clip: { ...current, ...edit } }],
        });
        return reply;
      });
    editDuring({ startBeat: 8 });
    await song.run({ place: "end", clipId: "song" });
    expect(song.clips()).toEqual([["song", 2, 8], ["song", 10, 4]]);

    editDuring({ durationBeats: 20 });
    expect(await song.run({ place: "end", clipId: "song" })).toMatchObject({
      status: "music-provider-error",
      message: expect.stringContaining("may still be billed"),
    });
    expect(window.composer.files.deleteStagedAsset).toHaveBeenCalledWith("assets/longer.wav", {
      projectGeneration: 0,
    });
  });

  it.each([
    ["no bar to insert at", { place: "middle" }, "Pass atBar"],
    ["a bar outside the clip", { place: "middle", atBar: 20 }, "not inside that clip"],
    ["too little music", { place: "end", lengthBars: 1 }, "2 to 60 bars"],
  ])("spends nothing with %s", async (_case, input, error) => {
    const result = await setUp([clip("song", 0, 8)]).run(input);
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining(error) });
    expect(invokeMusicExtend).not.toHaveBeenCalled();
  });

  it("spends nothing when something locked would have to move", async () => {
    const song = setUp([clip("song", 0, 8), clip("outro", 8, 4, { locked: true })]);
    expect(await song.run({ place: "end" })).toMatchObject({
      ok: false,
      error: expect.stringContaining("outro"),
    });
    expect(invokeMusicExtend).not.toHaveBeenCalled();
  });

  it("asks before an upload", async () => {
    invokeMusicExtend.mockResolvedValue({ requiresUploadConfirmation: true, message: "Upload?" });
    const song = setUp([clip("song", 0, 8)]);
    expect(await song.run({ place: "end" })).toMatchObject({
      status: "confirmation-required",
      message: "Upload?",
    });
    expect(song.dispatch).not.toHaveBeenCalled();
  });
});

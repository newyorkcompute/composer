import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MusicGenerationError } from "@composer/desktop/shared/music-generation-failure";
import {
  clearPendingPreviewAssets,
  executeChatTool,
} from "@/lib/agent/chat-tools";
import { buildChatContextRefs } from "@/lib/agent/chat-context-refs";
import { agentContextRefsSchema } from "@composer/desktop/shared/agent-chat";
import { formatContextRef } from "@composer/desktop/shared/format-project-context";
import { projectSchema } from "@composer/song/project-file";
import { cancelTrackedMusicRequests } from "@/lib/music/music-request-tracker";
import { cutLayer, type CutLayerInput } from "@/lib/music/cut-layer";
import {
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  DEMO_PROJECT,
  type AudioClip,
  type Project,
} from "@composer/song";
import {
  createInitialStore,
  projectReducer,
  resolveProject,
} from "@composer/song/store";

const { bounceProjectToWav } = vi.hoisted(() => ({
  bounceProjectToWav: vi.fn(),
}));
vi.mock("@/lib/audio/bounce-engine", () => ({ bounceProjectToWav }));

const RATE = 48_000;
/** Two seconds per bar. */
const TEMPO = 120;

function audioTrack(name: string) {
  const track = createEmptyAudioTrack(name);
  return {
    ...track,
    clips: [
      {
        id: `clip-${name}`,
        trackId: track.id,
        name,
        startBeat: 0,
        durationBeats: 64,
        assetPath: `assets/${name.replace(" ", "-")}.wav`,
        locked: false,
        ...DEFAULT_AUDIO_CLIP_FIELDS,
      },
    ],
  };
}

const project: Project = {
  ...DEMO_PROJECT,
  tempo: TEMPO,
  lengthBars: 16,
  selection: { ...DEMO_PROJECT.selection, barRange: { startBar: 2, endBar: 4 } },
  tracks: [audioTrack("Loop"), audioTrack("Lead Vocal")],
};

const input = {
  prompt: "a warm analog bassline",
  part: "synth bass",
  otherParts: "the loop",
  barRange: { startBar: 2, endBar: 4 },
  confirmUploadCost: true,
};

/** Samples stand in for encoded audio, so the decoder just reads them back. */
const encoded = (samples: Float32Array) =>
  new Uint8Array(samples.slice().buffer as ArrayBuffer);
const song = Float32Array.from(
  { length: 8 * RATE },
  (_, index) => Math.sin(index * 0.05 + (index / 9_000) ** 2) * 0.5,
);

function setup(start = project) {
  let store = createInitialStore(start);
  let generation = 5;
  const deps = {
    getStore: () => store,
    dispatch: vi.fn((action: Parameters<typeof projectReducer>[1]) => {
      store = projectReducer(store, action);
    }),
    getProjectGeneration: () => generation,
  };
  return {
    run: (overrides = {}) =>
      executeChatTool("addLayer", { ...input, ...overrides }, deps as never),
    current: () => resolveProject(store),
    /** As the editor does by itself for a new layer. */
    applyPreview: () => {
      store = projectReducer(store, { type: "APPLY_PREVIEW" });
      return store.committed;
    },
    undo: () => {
      store = projectReducer(store, { type: "UNDO" });
    },
    edit: (change: Partial<Project>) => {
      store = { ...store, committed: { ...store.committed, ...change } };
    },
    switchProject: () => {
      generation += 1;
    },
  };
}

describe("addLayer chat tool", () => {
  const addLayer = vi.fn();
  const importAudioData = vi.fn();
  const deleteStagedAsset = vi.fn(async () => undefined);
  const getMusicProvider = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    clearPendingPreviewAssets();
    getMusicProvider.mockResolvedValue({
      activeProviderId: "lyria",
      configuredProviderIds: ["lyria"],
    });
    bounceProjectToWav.mockResolvedValue({
      wav: encoded(song),
      missingAssets: [],
    });
    addLayer.mockImplementation(async (request: { requestId: string }) => ({
      // One second is enough to match, and keeps the test fast on CI.
      arrangement: encoded(song.slice(4 * RATE, 5 * RATE)),
      layer: encoded(song),
      generationSuccess: {
        clientRequestId: request.requestId,
        generationMode: "referenceConditioning",
        provider: "lyria",
        modelId: "lyria-4",
        providerSongId: "untrimmed-solo",
      },
    }));
    importAudioData.mockImplementation(async (name: string) => ({
      name,
      assetPath: `assets/${name}`,
      url: `composer-asset://${name}`,
    }));
    vi.stubGlobal("window", {
      composer: {
        settings: { getMusicProvider },
        music: { addLayer, cancel: vi.fn() },
        files: { importAudioData, deleteStagedAsset },
      },
    });
    vi.stubGlobal(
      "Worker",
      class {
        onmessage?: (event: { data: unknown }) => void;
        postMessage(request: CutLayerInput) {
          this.onmessage?.({ data: cutLayer(request) });
        }
        terminate() {}
      },
    );
    vi.stubGlobal(
      "OfflineAudioContext",
      class {
        async decodeAudioData(bytes: ArrayBuffer) {
          const samples = new Float32Array(bytes);
          return { numberOfChannels: 1, getChannelData: () => samples };
        }
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("shows the cost and what is left out before sending anything", async () => {
    const result = await setup().run({
      confirmUploadCost: undefined,
      barRange: undefined,
    });
    expect(result).toMatchObject({
      status: "confirmation-required",
      message: expect.stringMatching(/bars 3–4 .*\$0\.20/),
      barRange: { startBar: 2, endBar: 4 },
      uploads: ["Loop"],
      leftOutOfUpload: ["Lead Vocal"],
    });
    expect(bounceProjectToWav).not.toHaveBeenCalled();
    expect(addLayer).not.toHaveBeenCalled();
  });

  it("puts the layer on its own track, over the selected bars", async () => {
    const editor = setup();
    const existing = editor.current().tracks;
    const result = await editor.run();

    expect(result).toMatchObject({
      status: "audio-generated",
      targetTrack: "Synth bass",
    });
    const tracks = editor.current().tracks;
    expect(tracks.slice(0, 2)).toEqual(existing);
    expect(tracks[2]).toMatchObject({
      name: "Synth bass",
      clips: [
        {
          startBeat: 8,
          durationBeats: 8,
          alignment: { mode: "stretch", sourceSecondsPerBeat: 0.5 },
        },
      ],
    });
    const clip = tracks[2]!.clips[0]! as { generationMetadata?: object };
    expect(clip.generationMetadata).not.toHaveProperty("providerSongId");
  });

  it("selects the new layer, and Undo selects what was selected before", async () => {
    const editor = setup();
    await editor.run();
    const { selection, tracks } = editor.applyPreview();
    expect(selection).toEqual({
      ...project.selection,
      trackIds: [tracks[2]!.id],
      clipIds: [tracks[2]!.clips[0]!.id],
      noteIds: [],
    });
    editor.undo();
    expect(editor.current().selection).toEqual(project.selection);
  });

  it("leaves the selection alone when the user moved on meanwhile", async () => {
    const editor = setup();
    const selection = { ...project.selection, clipIds: ["clip-Lead Vocal"] };
    const respond = addLayer.getMockImplementation()!;
    addLayer.mockImplementation(async (request) => {
      editor.edit({ selection });
      return respond(request);
    });
    await editor.run();
    expect(editor.applyPreview().selection).toEqual(selection);
  });

  it("uploads the selected bars without vocals, repeated to 15 seconds", async () => {
    await setup().run();
    const bounced = bounceProjectToWav.mock.calls[0]![0] as Project;
    expect(bounced.lengthBars).toBe(4);
    expect(bounced.tracks.map(({ name }) => name)).toEqual(["Loop"]);
    // Four seconds, four times.
    expect(addLayer.mock.calls[0]![0]).toMatchObject({ durationMs: 16_000 });
  });

  it.each([
    "lead_vocal-01",
    "LeadVocals",
    "Vox2",
    "A cappella",
  ])("never uploads a soloed track called %s", async (name) => {
    const tracks = [audioTrack("Loop"), audioTrack(name), audioTrack("Bass")];
    const soloed = tracks.map((track, index) => ({ ...track, solo: index < 2 }));
    await setup({ ...project, tracks: soloed }).run();
    const bounced = bounceProjectToWav.mock.calls[0]![0] as Project;
    expect(bounced.tracks.map((track) => track.name)).toEqual(["Loop"]);
  });

  it("asks again for the bars instead of using a changed selection", async () => {
    expect(await setup().run({ barRange: undefined })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/barRange the user agreed to/),
    });
    expect(addLayer).not.toHaveBeenCalled();
  });

  it("says when Lyria stopped early", async () => {
    const respond = addLayer.getMockImplementation()!;
    addLayer.mockImplementation(async (request) => ({
      ...(await respond(request)),
      layer: encoded(song.slice(0, 3 * RATE)),
    }));
    expect((await setup().run()).note).toMatch(/last 1\.0 seconds .* silent/);
  });

  it("warns about billing when a paid layer cannot be saved", async () => {
    importAudioData.mockRejectedValue(new Error("Disk full."));
    expect(await setup().run()).toMatchObject({
      message: expect.stringMatching(/may still be billed.*Disk full\./),
    });
  });

  it("ignores missing audio outside the selected bars", async () => {
    const loop = audioTrack("Loop");
    const later = { ...loop.clips[0]!, id: "later", startBeat: 32, durationBeats: 4, assetPath: "assets/later.wav" };
    bounceProjectToWav.mockResolvedValue({
      wav: encoded(song),
      missingAssets: [later.assetPath],
    });
    const tracks = [{ ...loop, clips: [{ ...loop.clips[0]!, durationBeats: 16 }, later] }];
    expect(await setup({ ...project, tracks }).run()).toMatchObject({
      status: "audio-generated",
    });
  });

  it("adds nothing when the project is switched during the request", async () => {
    const editor = setup();
    const respond = addLayer.getMockImplementation()!;
    addLayer.mockImplementation(async (request) => {
      editor.switchProject();
      return respond(request);
    });
    expect(await editor.run()).toMatchObject({ status: "cancelled" });
    expect(importAudioData).not.toHaveBeenCalled();
  });

  describe("with singing", () => {
    const sung = {
      prompt: "a warm female lead vocal",
      part: "female voice",
      vocals: true,
      barRange: { startBar: 0, endBar: 8 },
    };

    it("sends the lyrics and keeps them with the clip", async () => {
      const editor = setup();
      const lyrics = "[Verse]\nPaper boats";
      const result = await editor.run({ ...sung, lyrics });

      expect(addLayer.mock.calls[0]![0]).toMatchObject({
        part: "lead vocal",
        voice: { lyrics },
      });
      expect(result).toMatchObject({ targetTrack: "Lead vocal" });
      expect(editor.current().tracks[2]!.clips[0]).toMatchObject({
        generationMetadata: {
          prompt: `a warm female lead vocal\n\nLyrics:\n${lyrics}`,
        },
      });
    });

    it("saves the words Lyria wrote, and shows them to the chat", async () => {
      const lyrics = "[Verse]\nFalling slow";
      const reply = addLayer.getMockImplementation()!;
      addLayer.mockImplementation(async (request) => {
        const result = await reply(request);
        return { ...result, generationSuccess: { ...result.generationSuccess, lyrics } };
      });
      const editor = setup();
      await editor.run(sung);

      const saved = projectSchema.parse(JSON.parse(JSON.stringify(editor.applyPreview())));
      expect(saved.tracks[2]!.clips[0]).toMatchObject({ generationMetadata: { lyrics } });
      const refs = agentContextRefsSchema.parse(buildChatContextRefs(editor.current()));
      expect(refs.map(formatContextRef).join("\n")).toContain(
        'sung lyrics: "[Verse]\\nFalling slow"',
      );
    });

    it("keeps the voice out of the next layer's upload", async () => {
      const editor = setup();
      await editor.run(sung);
      expect(await editor.run()).toMatchObject({
        leftOutOfUpload: ["Lead Vocal", "Lead vocal"],
      });
    });

    it("asks for more bars instead of cutting the words off", async () => {
      expect(await setup().run({ ...sung, barRange: input.barRange })).toMatchObject({
        ok: false,
        error: expect.stringMatching(/at least 15 seconds, which is 8 bars/),
      });
      expect(addLayer).not.toHaveBeenCalled();
    });

    it("does not pay for lyrics too long to save with the clip", async () => {
      const result = await setup().run({ ...sung, lyrics: "la ".repeat(550) });
      expect(result).toMatchObject({ error: expect.stringMatching(/1600 characters/) });
      expect(addLayer).not.toHaveBeenCalled();
    });

    it("sings again for a new take of a vocal clip", async () => {
      const editor = setup();
      await editor.run({
        newTakeOfClipId: "clip-Lead Vocal",
        barRange: { startBar: 0, endBar: 16 },
      });
      expect(addLayer.mock.calls[0]![0]).toMatchObject({ voice: {} });
    });
  });

  it("lets a second layer in the same turn hear the first", async () => {
    const editor = setup();
    await editor.run();
    await editor.run({ part: "pad" });
    const bounced = bounceProjectToWav.mock.calls[1]![0] as Project;
    expect(bounced.tracks.map(({ name }) => name)).toEqual(["Loop", "Synth bass"]);
  });

  it("keeps the layer in time when the tempo changes while it is made", async () => {
    const editor = setup();
    const respond = addLayer.getMockImplementation()!;
    addLayer.mockImplementation(async (request) => {
      editor.edit({ tempo: 100 });
      return respond(request);
    });
    await editor.run();
    expect(editor.current().tracks[2]!.clips[0]).toMatchObject({
      durationBeats: 8,
      alignment: { mode: "stretch", sourceSecondsPerBeat: 0.5 },
    });
  });

  it.each([
    ["an empty section", { wav: encoded(new Float32Array(song.length)), missingAssets: [] }],
    ["missing audio", { wav: encoded(song), missingAssets: ["assets/Loop.wav"] }],
  ])("sends nothing for %s", async (_, bounce) => {
    bounceProjectToWav.mockResolvedValue(bounce);
    const result = await setup().run();
    expect(result).toMatchObject({ status: "music-provider-error" });
    expect(addLayer).not.toHaveBeenCalled();
  });

  it("sends nothing when stopped while the mix is being made", async () => {
    bounceProjectToWav.mockImplementation(async () => {
      cancelTrackedMusicRequests();
      return { wav: encoded(song), missingAssets: [] };
    });
    expect(await setup().run()).toMatchObject({ status: "cancelled" });
    expect(addLayer).not.toHaveBeenCalled();
  });

  it("drops the layer when stopped while saving it", async () => {
    const editor = setup();
    const save = importAudioData.getMockImplementation()!;
    importAudioData.mockImplementation(async (name: string) => {
      cancelTrackedMusicRequests();
      return save(name);
    });
    expect(await editor.run()).toMatchObject({ status: "cancelled" });
    expect(deleteStagedAsset).toHaveBeenCalledTimes(1);
    expect(editor.current().tracks).toHaveLength(2);
  });

  it("does not import when stopped while cutting the layer", async () => {
    const editor = setup();
    vi.stubGlobal(
      "Worker",
      class {
        onmessage?: (event: { data: unknown }) => void;
        postMessage(request: CutLayerInput) {
          cancelTrackedMusicRequests();
          this.onmessage?.({ data: cutLayer(request) });
        }
        terminate() {}
      },
    );
    expect(await editor.run()).toMatchObject({ status: "cancelled" });
    expect(importAudioData).not.toHaveBeenCalled();
    expect(editor.current().tracks).toHaveLength(2);
  });

  it("adds nothing when Lyria refuses", async () => {
    addLayer.mockRejectedValue(new MusicGenerationError("Blocked."));
    const editor = setup();
    expect(await editor.run()).toMatchObject({ message: "Blocked." });
    expect(editor.current().tracks).toHaveLength(2);
  });

  it("cleans up when the project is switched", async () => {
    const editor = setup();
    const save = importAudioData.getMockImplementation()!;
    importAudioData.mockImplementation(async (name: string) => {
      editor.switchProject();
      return save(name);
    });
    expect(await editor.run()).toMatchObject({ status: "cancelled" });
    expect(deleteStagedAsset).toHaveBeenCalledTimes(1);
    expect(editor.current().tracks).toHaveLength(2);
  });

  describe("as a new take", () => {
    const bass = {
      ...project.tracks[0]!.clips[0]!,
      id: "clip-bass",
      name: "Bass",
      assetPath: "assets/bass.wav",
      // Trimmed to start a beat after the bar line.
      startBeat: 9,
      durationBeats: 7,
    } as AudioClip;
    const withBass: Project = {
      ...project,
      tracks: [
        ...project.tracks,
        { ...audioTrack("Bass"), id: "bass", clips: [{ ...bass, trackId: "bass" }] },
      ],
    };

    it("goes into the clip, in time, without Lyria hearing the old take", async () => {
      const editor = setup(withBass);
      const asked = await editor.run({
        newTakeOfClipId: "clip-bass",
        barRange: undefined,
        confirmUploadCost: undefined,
      });
      expect(asked).toMatchObject({
        barRange: { startBar: 2, endBar: 4 },
        uploads: ["Loop"],
      });

      const result = await editor.run({ newTakeOfClipId: "clip-bass" });

      expect(result).toMatchObject({ takeNumber: 2, takeCount: 2 });
      const tracks = editor.current().tracks;
      expect(tracks).toHaveLength(3);
      expect(tracks[2]!.clips).toMatchObject([
        {
          id: "clip-bass",
          startBeat: 9,
          durationBeats: 7,
          sourceOffsetBeats: 1,
          otherTakes: [{ assetPath: "assets/bass.wav" }],
        },
      ]);
      expect(bounceProjectToWav.mock.calls[0]![0].tracks).toHaveLength(1);
    });

    it("asks again if the clip moved after the user agreed", async () => {
      const result = await setup(withBass).run({
        newTakeOfClipId: "clip-bass",
        barRange: { startBar: 4, endBar: 6 },
      });
      expect(result).toMatchObject({ ok: false });
      expect(addLayer).not.toHaveBeenCalled();
    });
  });

  it.each([
    [["elevenlabs"], { ok: false, error: expect.stringContaining("Only Google Lyria") }],
    [["lyria", "elevenlabs"], { status: "confirmation-required" }],
  ])("with ElevenLabs chosen and keys for %o", async (configuredProviderIds, expected) => {
    getMusicProvider.mockResolvedValue({
      activeProviderId: "elevenlabs",
      configuredProviderIds,
    });
    expect(await setup().run({ confirmUploadCost: undefined })).toMatchObject(expected);
    expect(addLayer).not.toHaveBeenCalled();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MusicGenerationError } from "@composer/ai-music/errors";
import { executeChatTool } from "@/lib/agent/chat-tools";
import { clearPendingPreviewAssets } from "@/lib/music/pending-preview-assets";
import { buildChatContextRefs } from "@/lib/agent/chat-context-refs";
import { agentContextRefsSchema } from "@composer/assistant/chat-request";
import { formatContextRef } from "@composer/assistant/format-project-context";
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
import { resolveProject } from "@composer/song/helpers";
import { createInitialStore, projectReducer } from "@composer/song/store";

const { exportSong, splitSamples } = vi.hoisted(() => ({
  exportSong: vi.fn(),
  splitSamples: vi.fn(),
}));
vi.mock("@/lib/editor/drop-import-audio", () => ({ loadAudioDurationBeats: async () => 8 }));
vi.mock("@/lib/music/generated-audio-beat-detection", () => ({
  detectGeneratedAudioBeatEvidence: async () => ({ status: "unavailable" }),
}));
vi.mock("@/lib/stems/split-on-computer", () => ({ splitSamples, splitOnComputer: vi.fn() }));
vi.mock("@/lib/audio/audio-engine", () => ({
  audioEngine: { exportSong },
}));

vi.mock("@/lib/audio/encode-song", () => ({
  encodeSong: async (_wav: Uint8Array, format: string) => new TextEncoder().encode(format),
}));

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
    exportSong.mockResolvedValue({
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
          // Composer's own files are real ones, with a header of 44 bytes.
          const isWav = new TextDecoder().decode(bytes.slice(0, 4)) === "RIFF";
          const samples = isWav
            ? Float32Array.from(new Int16Array(bytes, 44), (sample) => sample / 32_768)
            : new Float32Array(bytes);
          return { numberOfChannels: 1, getChannelData: () => samples };
        }
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("fits the bars it was given without asking first, and says what Lyria did not hear", async () => {
    expect(await setup().run()).toMatchObject({
      status: "audio-generated",
      madeWith: expect.stringContaining("$0.20"),
      barRange: { startBar: 2, endBar: 4 },
      leftOutOfUpload: ["Lead Vocal"],
    });
    expect(exportSong.mock.calls[0]![0].tracks).toMatchObject([{ name: "Loop" }]);
    expect(addLayer).toHaveBeenCalledOnce();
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

  it("leaves the selection to the user", async () => {
    const editor = setup();
    await editor.run();
    expect(editor.applyPreview().selection).toEqual(project.selection);
  });

  it("uploads the selected bars without vocals, repeated to 15 seconds", async () => {
    await setup().run();
    const bounced = exportSong.mock.calls[0]![0] as Project;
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
    const bounced = exportSong.mock.calls[0]![0] as Project;
    expect(bounced.tracks.map((track) => track.name)).toEqual(["Loop"]);
  });

  it("says when Lyria stopped early", async () => {
    const respond = addLayer.getMockImplementation()!;
    addLayer.mockImplementation(async (request) => ({
      ...(await respond(request)),
      layer: encoded(song.slice(0, 3 * RATE)),
    }));
    expect((await setup().run()).note).toMatch(/last 1\.0 seconds .* silent/);
  });

  it.each([
    ["names the bars at the end where nothing can be heard", 1.9, /almost nothing can be heard in bar 4\./],
    ["leaves out a rest of less than a bar", 2.5, null],
  ])("%s", async (_, soundSeconds, warning) => {
    const respond = addLayer.getMockImplementation()!;
    // Lyria leaves a faint noise in place of silence.
    const fading = song.map((sample, index) => (index < soundSeconds * RATE ? sample : sample * 0.005));
    addLayer.mockImplementation(async (request) => ({ ...(await respond(request)), layer: encoded(fading) }));
    const { note } = await setup().run();
    if (warning) expect(note).toMatch(warning);
    else expect(note).not.toMatch(/silent|heard in/);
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
    exportSong.mockResolvedValue({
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
      const output = await editor.run(sung);
      expect(output).toMatchObject({ clipId: expect.any(String), lyrics });

      const saved = projectSchema.parse(JSON.parse(JSON.stringify(editor.applyPreview())));
      expect(saved.tracks[2]!.clips[0]).toMatchObject({ generationMetadata: { lyrics } });
      const song = editor.current();
      const selection = { ...song.selection, clipIds: [saved.tracks[2]!.clips[0]!.id] };
      const refs = agentContextRefsSchema.parse(buildChatContextRefs({ ...song, selection }));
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
    const bounced = exportSong.mock.calls[1]![0] as Project;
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
    exportSong.mockResolvedValue(bounce);
    const result = await setup().run();
    expect(result).toMatchObject({ status: "music-provider-error" });
    expect(addLayer).not.toHaveBeenCalled();
  });

  it("sends nothing when stopped while the mix is being made", async () => {
    exportSong.mockImplementation(async () => {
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

  describe("when Google blocks it", () => {
    const drums = { prompt: "a tight rock beat", part: "Drums", otherParts: "the tune" };
    /** How loud each stem is, first in Lyria's version of the song and then in the song itself. */
    const stemsAre = (...levels: number[]) => {
      for (const level of levels) {
        splitSamples.mockImplementationOnce(async ([left]: [Float32Array]) =>
          ["Drums", "Bass", "Vocals"].map((label) => ({ label, wav: encoded(left.map((sample) => sample * level)) })),
        );
      }
    };
    const generate = vi.fn();

    beforeEach(() => {
      splitSamples.mockReset();
      generate.mockReset();
      generate.mockResolvedValue({
        name: "drums.mp3",
        assetPath: "assets/drums.mp3",
        url: "composer-asset://drums.mp3",
        generationSuccess: { clientRequestId: "00000000-0000-4000-8000-000000000001", generationMode: "prompt", provider: "elevenlabs", modelId: "music_v2_5" },
      });
      Object.assign(window.composer.music, { generate, onProgress: () => () => undefined });
    });

    const blockSolo = () => {
      const respond = addLayer.getMockImplementation()!;
      addLayer.mockImplementation(async (request) => ({ ...(await respond(request)), layer: undefined }));
    };
    const block = () =>
      addLayer.mockRejectedValue(new MusicGenerationError("Blocked.", { refused: true }));
    const hasElevenLabs = () =>
      getMusicProvider.mockResolvedValue({
        activeProviderId: "lyria",
        configuredProviderIds: ["lyria", "elevenlabs"],
      });

    it("takes the drums out of Lyria's version, for the price of one request", async () => {
      blockSolo();
      stemsAre(0.7, 0.05);
      const editor = setup();
      const result = await editor.run(drums);
      expect(addLayer.mock.calls[0]![0]).toMatchObject({ canSplit: true });
      expect(result).toMatchObject({
        status: "audio-generated",
        targetTrack: "Drums",
        madeWith: "Google Lyria · about $0.10",
        note: expect.stringContaining("took it out of Lyria's version"),
      });
      expect(editor.current().tracks).toHaveLength(3);
      expect(generate).not.toHaveBeenCalled();
    });

    it.each([
      ["a part that the splitter can't tell apart", { part: "guitar" }, project],
      ["drums over drums", drums, { ...project, tracks: [audioTrack("Loop"), audioTrack("Snare")] }],
      ["drums over drums that only the chat knows of", { ...drums, otherParts: "the piano and drum loop" }, project],
    ])("doesn't settle for Lyria's version for %s", async (_, overrides, start) => {
      await setup(start).run(overrides);
      expect(addLayer.mock.calls[0]![0]).not.toHaveProperty("canSplit");
    });

    it("doesn't pass off drums that the song had as new ones", async () => {
      blockSolo();
      stemsAre(0.7, 0.6);
      const editor = setup();
      expect(await editor.run(drums)).toMatchObject({
        status: "music-provider-error",
        message: expect.stringMatching(/already has drums.*paid for/),
      });
      expect(editor.current().tracks).toHaveLength(2);
    });

    it("has ElevenLabs write drums on a track of their own when Lyria makes nothing", async () => {
      block();
      hasElevenLabs();
      const selected = project.tracks[0]!;
      const editor = setup({ ...project, selection: { ...project.selection, trackIds: [selected.id] } });
      const result = await editor.run(drums);
      expect(generate).toHaveBeenCalledOnce();
      expect(generate.mock.calls[0]![0]).toMatchObject({
        providerId: "elevenlabs",
        prompt: expect.stringMatching(/^Solo Drums.*a tight rock beat.*120 BPM/),
        musicLengthMs: 4_000,
      });
      expect(result).toMatchObject({
        status: "audio-generated",
        tool: "addLayer",
        madeWith: "ElevenLabs · about $0.01",
        note: expect.stringMatching(/Blocked\..*did not hear the song/),
      });
      const tracks = editor.current().tracks;
      expect(tracks).toHaveLength(3);
      expect(tracks[0]!.clips).toEqual(selected.clips);
    });

    it("says why both services failed", async () => {
      block();
      hasElevenLabs();
      generate.mockRejectedValue(new MusicGenerationError("Out of quota."));
      expect(await setup().run(drums)).toMatchObject({
        status: "music-provider-error",
        message: "Blocked. ElevenLabs could not make it either. Out of quota.",
      });
    });

    it.each([
      ["a bass, which has to follow the chords", {}, hasElevenLabs, block],
      ["someone without ElevenLabs", drums, () => undefined, block],
      ["a failure that is no refusal", drums, hasElevenLabs, () => addLayer.mockRejectedValue(new MusicGenerationError("Timed out."))],
      ["someone who pressed Stop", drums, hasElevenLabs, () =>
        addLayer.mockImplementation(async () => {
          cancelTrackedMusicRequests();
          return { kind: "music-provider-failure", message: "Blocked.", refused: true };
        })],
    ])("doesn't pay ElevenLabs for %s", async (_, overrides, providers, fail) => {
      providers();
      fail();
      await setup().run(overrides);
      expect(generate).not.toHaveBeenCalled();
    });

    it("doesn't pay ElevenLabs when Stop comes while the drums are taken out", async () => {
      hasElevenLabs();
      blockSolo();
      splitSamples.mockImplementation(async () => {
        cancelTrackedMusicRequests();
        throw new Error("No stems.");
      });
      expect(await setup().run(drums)).toMatchObject({ status: "cancelled" });
      expect(generate).not.toHaveBeenCalled();
    });

    it.each([
      ["Stop comes", () => cancelTrackedMusicRequests(), ["lyria", "elevenlabs"]],
      ["the key is removed", () => undefined, ["lyria"]],
    ])("doesn't pay for anything else when %s between the two services", async (_, happen, configuredProviderIds) => {
      block();
      hasElevenLabs();
      addLayer.mockImplementation(async () => {
        getMusicProvider.mockImplementation(async () => {
          happen();
          return { activeProviderId: "lyria", configuredProviderIds };
        });
        throw new MusicGenerationError("Blocked.", { refused: true });
      });
      const editor = setup();
      await editor.run(drums);
      expect(generate).not.toHaveBeenCalled();
      expect(editor.current().tracks).toHaveLength(2);
    });

    it("doesn't pay ElevenLabs once another song is open", async () => {
      hasElevenLabs();
      const editor = setup();
      addLayer.mockImplementation(async () => {
        editor.switchProject();
        throw new MusicGenerationError("Blocked.", { refused: true });
      });
      expect(await editor.run(drums)).toMatchObject({ status: "cancelled" });
      expect(generate).not.toHaveBeenCalled();
    });
  });

  describe("with a Mureka key", () => {
    const drums = { prompt: "a tight rock beat", part: "Drums", otherParts: "the tune" };
    const keys = (activeProviderId: string, ...others: string[]) =>
      getMusicProvider.mockResolvedValue({
        activeProviderId,
        configuredProviderIds: [activeProviderId, ...others],
      });
    const asked = () => addLayer.mock.calls.map(([{ providerId }]) => providerId);
    const generate = vi.fn();

    beforeEach(() => {
      generate.mockReset();
      Object.assign(window.composer.music, { generate, onProgress: () => () => undefined });
      const lyria = addLayer.getMockImplementation()!;
      addLayer.mockImplementation(async (request) =>
        request.providerId === "lyria"
          ? lyria(request)
          : {
              layer: encoded(Float32Array.from({ length: 16 * RATE }, (_, index) => song[index % song.length]!)),
              generationSuccess: {
                clientRequestId: request.requestId,
                generationMode: "prompt",
                provider: "mureka",
                modelId: "mureka-8",
                providerPrompt: "a tight rock beat, 120 BPM",
                outputFormat: "audio/wav",
              },
            },
      );
    });
    const blockLyria = () => {
      const respond = addLayer.getMockImplementation()!;
      addLayer.mockImplementation(async (request) => {
        if (request.providerId === "lyria") throw new MusicGenerationError("Blocked.", { refused: true });
        return respond(request);
      });
    };

    it("writes the part with Mureka when that is picked, from an M4A", async () => {
      keys("mureka", "lyria");
      const editor = setup();
      expect(await editor.run(drums)).toMatchObject({
        status: "audio-generated",
        madeWith: "Mureka · about $0.09",
        timingConfirmed: true,
      });
      expect(asked()).toEqual(["mureka"]);
      expect(new TextDecoder().decode(addLayer.mock.calls[0]![0].mix)).toBe("m4a");
      const saved = projectSchema.parse(JSON.parse(JSON.stringify(editor.applyPreview())));
      expect(saved.tracks[2]!.clips[0]).toMatchObject({
        generationMetadata: { provider: "mureka", modelId: "mureka-8" },
      });
    });

    it.each([
      ["a voice", { vocals: true, barRange: { startBar: 0, endBar: 8 } }],
      ["an instrument it doesn't offer", { part: "harmonica" }],
    ])("leaves %s to Lyria, or says so without a key for it", async (_, overrides) => {
      keys("mureka", "lyria");
      await setup().run(overrides);
      expect(asked()).toEqual(["lyria"]);

      keys("mureka");
      expect(await setup().run(overrides)).toMatchObject({
        ok: false,
        error: expect.stringContaining("Mureka can't write this part"),
      });
      expect(addLayer).toHaveBeenCalledOnce();
    });

    it("has Mureka write what Google blocks, before ElevenLabs", async () => {
      keys("lyria", "elevenlabs", "mureka");
      blockLyria();
      expect(await setup().run(drums)).toMatchObject({
        madeWith: "Mureka · about $0.09",
        note: expect.stringMatching(/Mureka made this.*Blocked\./),
      });
      expect(asked()).toEqual(["lyria", "mureka"]);
      expect(generate).not.toHaveBeenCalled();
    });

    it("goes on to ElevenLabs for drums when Mureka fails too", async () => {
      keys("lyria", "elevenlabs", "mureka");
      addLayer.mockImplementation(async ({ providerId }) => {
        throw new MusicGenerationError(providerId === "lyria" ? "Blocked." : "No credit.", {
          refused: providerId === "lyria",
        });
      });
      generate.mockRejectedValue(new MusicGenerationError("Out of quota."));
      expect(await setup().run(drums)).toMatchObject({
        message:
          "Blocked. Mureka could not make it either. No credit. ElevenLabs could not make it either. Out of quota.",
      });
      expect(await setup().run()).toMatchObject({
        message: "Blocked. Mureka could not make it either. No credit.",
      });
      expect(generate).toHaveBeenCalledOnce();
    });

    it("pays nobody else for a part that Mureka made and Composer couldn't save", async () => {
      keys("lyria", "elevenlabs", "mureka");
      blockLyria();
      importAudioData.mockRejectedValue(new Error("Disk full."));
      expect(await setup().run(drums)).toMatchObject({
        message: expect.stringMatching(/^Mureka made the layer.*Disk full/),
      });
      expect(generate).not.toHaveBeenCalled();
    });

    it("pays nobody else when Mureka may have charged", async () => {
      keys("lyria", "elevenlabs", "mureka");
      addLayer.mockImplementation(async ({ providerId }) => {
        throw providerId === "lyria"
          ? new MusicGenerationError("Blocked.", { refused: true })
          : new MusicGenerationError("The download failed.", { mayBeCharged: true });
      });
      expect(await setup().run(drums)).toMatchObject({ message: "The download failed." });
      expect(generate).not.toHaveBeenCalled();
    });

    it("doesn't ask Mureka after Stop", async () => {
      keys("lyria", "mureka");
      addLayer.mockImplementation(async () => {
        cancelTrackedMusicRequests();
        return { kind: "music-provider-failure", message: "Blocked.", refused: true };
      });
      expect(await setup().run(drums)).toMatchObject({ status: "cancelled" });
      expect(asked()).toEqual(["lyria"]);
    });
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
      const result = await editor.run({ newTakeOfClipId: "clip-bass", barRange: undefined });

      expect(result).toMatchObject({
        takeNumber: 2,
        takeCount: 2,
        barRange: { startBar: 2, endBar: 4 },
      });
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
      expect(exportSong.mock.calls[0]![0].tracks).toHaveLength(1);
    });
  });

  it.each([
    [["elevenlabs"], { ok: false, error: expect.stringContaining("Only Google Lyria or Mureka") }, 0],
    [["lyria", "elevenlabs"], { status: "audio-generated" }, 1],
  ])("with ElevenLabs chosen and keys for %o", async (configuredProviderIds, expected, requests) => {
    getMusicProvider.mockResolvedValue({
      activeProviderId: "elevenlabs",
      configuredProviderIds,
    });
    expect(await setup().run()).toMatchObject(expected);
    expect(addLayer).toHaveBeenCalledTimes(requests);
  });
});

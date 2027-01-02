// @vitest-environment jsdom
import { MusicGenerationError } from "@composer/ai-music/errors";
import "../../../test/setup-react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { UNAVAILABLE_BEAT_DETECTION_EVIDENCE } from "@composer/song/audio-clip-alignment";
import { DEMO_PROJECT } from "@composer/song/demo";
import { createInitialStore, projectReducer } from "@composer/song/store";
import type { StoreAction } from "@composer/song/types";
import { executeChatTool } from "./chat-tools";
import { detectGeneratedAudioBeatEvidence } from "@/lib/music/generated-audio-beat-detection";
import { loadAudioDurationBeats } from "@/lib/editor/drop-import-audio";

const invokeMusicGenerate = vi.fn();
const getMusicProvider = vi.fn();

vi.mock("@/lib/music/music-ipc", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/music/music-ipc")>();
  return {
    ...actual,
    invokeMusicGenerate: (...args: unknown[]) => invokeMusicGenerate(...args),
    invokeMusicPlan: vi.fn(),
    invokeMusicInpaint: vi.fn(),
    invokeMusicGenerateWithReference: vi.fn(),
  };
});

vi.mock("@/lib/editor/drop-import-audio", () => ({
  loadAudioDurationBeats: vi.fn(),
}));

vi.mock("@/lib/music/generated-audio-beat-detection", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/music/generated-audio-beat-detection")>();
  return {
    ...actual,
    detectGeneratedAudioBeatEvidence: vi.fn(actual.detectGeneratedAudioBeatEvidence),
  };
});

const REQUEST_ID = "00000000-0000-4000-8000-000000000001";

function installComposerMock(): void {
  Object.assign(globalThis.window, {
    composer: {
      settings: { getMusicProvider },
      files: {
        deleteStagedAsset: vi.fn().mockResolvedValue(undefined),
      },
    },
  });
}

describe("generateAudio chat tool", () => {
  beforeEach(() => {
    installComposerMock();
    invokeMusicGenerate.mockReset();
    getMusicProvider.mockResolvedValue({ activeProviderId: "elevenlabs" });
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(16);
    vi.mocked(detectGeneratedAudioBeatEvidence).mockResolvedValue(
      UNAVAILABLE_BEAT_DETECTION_EVIDENCE,
    );
  });

  it("cleans staged audio and returns cancelled when generation goes stale during beat detection", async () => {
    invokeMusicGenerate.mockResolvedValue({
      assetPath: "assets/generated.mp3",
      url: "composer-asset://generated.mp3",
      name: "generated.mp3",
      generationSuccess: {
        clientRequestId: REQUEST_ID,
        generationMode: "prompt",
        providerPrompt: "Warm pad",
        providerRequestId: "req-123",
      },
    });

    let projectGeneration = 0;
    vi.mocked(detectGeneratedAudioBeatEvidence).mockImplementation(async () => {
      projectGeneration = 1;
      return UNAVAILABLE_BEAT_DETECTION_EVIDENCE;
    });

    const dispatch = vi.fn();
    const deps = {
      getStore: () => createInitialStore(DEMO_PROJECT),
      dispatch,
      getProjectGeneration: () => projectGeneration,
    };

    const result = await executeChatTool(
      "generateAudio",
      { prompt: "Warm pad", barRange: { startBar: 0, endBar: 4 } },
      deps,
    );

    expect(result).toMatchObject({
      status: "cancelled",
      reason: "Music generation was stopped.",
    });
    expect(window.composer.files.deleteStagedAsset).toHaveBeenCalledOnce();
    expect(window.composer.files.deleteStagedAsset).toHaveBeenCalledWith(
      "assets/generated.mp3",
      { projectGeneration: 0 },
    );
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("returns structured beat-detection evidence and autoSelectedStretch in alignment", async () => {
    invokeMusicGenerate.mockResolvedValue({
      assetPath: "assets/generated.mp3",
      url: "composer-asset://generated.mp3",
      name: "generated.mp3",
      generationSuccess: {
        clientRequestId: REQUEST_ID,
        generationMode: "prompt",
        providerPrompt: "Warm pad",
        providerRequestId: "req-123",
      },
    });
    vi.mocked(detectGeneratedAudioBeatEvidence).mockResolvedValue({
      status: "high",
      confidence: 0.85,
      estimatedBpm: 120,
      transientCount: 8,
      matchesProjectTempo: true,
      method: "local-transient-bpm",
    });
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(20);

    const dispatch = vi.fn();
    const deps = {
      getStore: () => createInitialStore(DEMO_PROJECT),
      dispatch,
      getProjectGeneration: () => 0,
    };

    const result = await executeChatTool(
      "generateAudio",
      { prompt: "Warm pad", barRange: { startBar: 0, endBar: 4 } },
      deps,
    );

    expect(result.status).toBe("audio-generated");
    expect(result.alignment).toMatchObject({
      defaultMode: "stretch",
      autoSelectedStretch: true,
      beatDetection: {
        status: "high",
        confidence: 0.85,
        estimatedBpm: 120,
        transientCount: 8,
        matchesProjectTempo: true,
        method: "local-transient-bpm",
      },
    });
  });

  it("returns music-provider-error when generation fails before preview", async () => {
    invokeMusicGenerate.mockRejectedValue(
      new MusicGenerationError("ElevenLabs quota exceeded."),
    );

    const result = await executeChatTool(
      "generateAudio",
      { prompt: "Warm pad", barRange: { startBar: 0, endBar: 4 } },
      {
        getStore: () => createInitialStore(DEMO_PROJECT),
        dispatch: vi.fn(),
        getProjectGeneration: () => 0,
      },
    );

    expect(result).toMatchObject({
      status: "music-provider-error",
      message: "ElevenLabs quota exceeded.",
    });
  });

  it("returns cancelled when IPC reports cancellation before preview", async () => {
    const { MusicCancelledError } = await import("@composer/ai-music/errors");
    invokeMusicGenerate.mockRejectedValue(new MusicCancelledError());

    const result = await executeChatTool(
      "generateAudio",
      { prompt: "Warm pad", barRange: { startBar: 0, endBar: 4 } },
      {
        getStore: () => createInitialStore(DEMO_PROJECT),
        dispatch: vi.fn(),
        getProjectGeneration: () => 0,
      },
    );

    expect(result).toMatchObject({
      status: "cancelled",
      reason: "Music generation was stopped.",
    });
  });

  it.each([
    ["acemusic", "acemusic1.1-preview", "ACE Music"],
    ["mureka", "mureka-9.6", "Mureka"],
  ])("cuts a song from %s to the bars of a short part, and keeps where it came from", async (provider, modelId, name) => {
    getMusicProvider.mockResolvedValue({ activeProviderId: provider });
    invokeMusicGenerate.mockResolvedValue({
      assetPath: "assets/generated.flac",
      url: "composer-asset://generated.flac",
      name: "generated.flac",
      generationSuccess: {
        clientRequestId: REQUEST_ID,
        generationMode: "prompt",
        provider,
        modelId,
        providerRequestId: "t_1",
        outputFormat: "audio/flac",
      },
    });
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(64);
    const dispatch = vi.fn();

    const result = await executeChatTool(
      "generateAudio",
      { prompt: "Warm pad", barRange: { startBar: 0, endBar: 4 } },
      {
        getStore: () => createInitialStore(DEMO_PROJECT),
        dispatch,
        getProjectGeneration: () => 0,
      },
    );

    expect(result).toMatchObject({ madeWith: `${name} · about $0.15` });
    const { clip } = dispatch.mock.calls[0]![0].transaction.takes[0].patches.at(-1);
    expect(clip.durationBeats).toBe(16);
    expect(clip.generationMetadata).toMatchObject({
      provider,
      modelId,
      outputFormat: "audio/flac",
      providerRequestId: "t_1",
    });
  });

  describe("following the song", () => {
    const run = (input: object) =>
      executeChatTool(
        "generateAudio",
        { prompt: "Warm band", barRange: { startBar: 0, endBar: 4 }, ...input },
        {
          getStore: () => createInitialStore(DEMO_PROJECT),
          dispatch: vi.fn(),
          getProjectGeneration: () => 0,
        },
      );

    beforeEach(() => {
      getMusicProvider.mockResolvedValue({ activeProviderId: "acemusic" });
      invokeMusicGenerate.mockRejectedValue(new MusicGenerationError("Stop here."));
    });

    it("sends the chords and the melody, for the whole length that ACE Music writes", async () => {
      const melodyTrack = DEMO_PROJECT.tracks.find((track) => track.kind === "midi")!;
      const startBar = Math.floor(melodyTrack.clips[0]!.startBeat / 4);
      await run({
        barRange: { startBar, endBar: startBar + 4 },
        follow: { chords: ["Am", "F"], melodyTrackId: melodyTrack.id },
      });
      const { score } = invokeMusicGenerate.mock.calls[0]![0];
      expect(score).toContain('"Am"');
      expect(score).toMatch(/V: Ins\n.*[A-G]/);
      const secondsPerBar = (4 * 60) / DEMO_PROJECT.tempo;
      expect(score.match(/"Am"|"F"/g)).toHaveLength(Math.ceil(30 / secondsPerBar));
    });

    it("hears a tune that the chat wrote in the same turn, which is only staged", async () => {
      let store = createInitialStore(DEMO_PROJECT);
      const deps = {
        getStore: () => store,
        dispatch: (action: StoreAction) => {
          store = projectReducer(store, action);
        },
        getProjectGeneration: () => 0,
      };
      const barRange = { startBar: 0, endBar: 4 };
      const written = await executeChatTool(
        "writeMidi",
        { part: "Tune", instrument: "piano", barRange, notes: "A4@0:4 v90" },
        deps,
      );
      const { track } = written as { track: { id: string } };
      await executeChatTool(
        "generateAudio",
        { prompt: "Warm band", barRange, follow: { melodyTrackId: track.id } },
        deps,
      );
      expect(invokeMusicGenerate.mock.calls[0]![0].score).toContain("A16");
    });

    it.each([
      [{}, "acemusic", "Give the chords or a melody"],
      [{ chords: ["Cadd9"] }, "acemusic", 'the chord "Cadd9"'],
      [{ melodyTrackId: "gone" }, "acemusic", "on a MIDI track"],
      [{ chords: ["Am"] }, "elevenlabs", "Only ACE Music can follow"],
    ])("pays for nothing when it can't: %j with %s", async (follow, activeProviderId, error) => {
      getMusicProvider.mockResolvedValue({ activeProviderId });
      expect(await run({ follow })).toMatchObject({ error: expect.stringContaining(error) });
      expect(invokeMusicGenerate).not.toHaveBeenCalled();
    });
  });

  describe("with Google Lyria", () => {
    function lyriaDeps() {
      const dispatch = vi.fn();
      return {
        dispatch,
        deps: {
          getStore: () => createInitialStore(DEMO_PROJECT),
          dispatch,
          getProjectGeneration: () => 0,
        },
      };
    }

    beforeEach(() => {
      getMusicProvider.mockResolvedValue({ activeProviderId: "lyria" });
      invokeMusicGenerate.mockResolvedValue({
        assetPath: "assets/generated.wav",
        url: "composer-asset://generated.wav",
        name: "generated.wav",
        generationSuccess: {
          clientRequestId: REQUEST_ID,
          generationMode: "prompt",
          provider: "lyria",
          modelId: "lyria-4",
          lyriaOutputFormat: "audio/wav",
        },
      });
    });

    it.each([
      [{ name: "upright bass" }, "Upright bass"],
      // A server older than the app sends no name.
      [{}, "Modern lo-fi hip hop"],
    ])("gives a new track and its clip a short name, given %j", async (named, expected) => {
      vi.mocked(loadAudioDurationBeats).mockResolvedValue(16);
      const { deps, dispatch } = lyriaDeps();

      await executeChatTool(
        "generateAudio",
        {
          prompt: "Modern lo-fi hip hop upright bass, warm and round, played behind the beat",
          barRange: { startBar: 0, endBar: 4 },
          ...named,
        },
        deps,
      );

      const patches = dispatch.mock.calls[0]![0].transaction.takes[0].patches;
      expect(patches).toMatchObject([
        { type: "addAudioTrack", track: { name: expected } },
        { type: "addAudioClip", clip: { name: expected } },
      ]);
    });

    it("requests a whole instrumental song and grows the project to hold it", async () => {
      const songBeats = DEMO_PROJECT.lengthBars * 4 + 401;
      vi.mocked(loadAudioDurationBeats).mockResolvedValue(songBeats);
      const { deps, dispatch } = lyriaDeps();

      const result = await executeChatTool(
        "generateAudio",
        {
          prompt: "Melodic house",
          songLengthSeconds: 180,
          barRange: { startBar: 0, endBar: 4 },
        },
        deps,
      );

      expect(result.status).toBe("audio-generated");
      const request = invokeMusicGenerate.mock.calls[0]![0];
      expect(request.musicLengthMs).toBeGreaterThan(175_000);
      expect(request.musicLengthMs).toBeLessThanOrEqual(180_000);
      expect(request.forceInstrumental).toBe(true);
      expect(request.prompt).toContain("complete instrumental song");
      const patches = dispatch.mock.calls[0]![0].transaction.takes[0].patches;
      expect(patches[0]).toEqual({
        type: "extendProject",
        lengthBars: Math.ceil(songBeats / 4),
      });
      const clip = patches.at(-1).clip;
      expect(clip.durationBeats).toBe(songBeats);
      expect(clip.generationMetadata.outputFormat).toBe("audio/wav");
      expect(result.barRange).toEqual({
        startBar: 0,
        endBar: Math.ceil(songBeats / 4),
      });
    });

    it("sings the user's lyrics, also when vocals is left out", async () => {
      invokeMusicGenerate.mockRejectedValue(new MusicGenerationError("stop"));
      const lyrics = "[Verse 1]\nPaper boats";
      await executeChatTool(
        "generateAudio",
        { prompt: "Indie folk", barRange: { startBar: 0, endBar: 8 }, songLengthSeconds: 180, lyrics },
        lyriaDeps().deps,
      );

      const request = invokeMusicGenerate.mock.calls[0]![0];
      expect(request).toMatchObject({ lyrics, forceInstrumental: false });
      expect(request.prompt).toContain("song with vocals");
      expect(request.prompt).not.toContain("Paper boats");
    });

    it("reports the song length at the tempo it was placed at", async () => {
      vi.mocked(loadAudioDurationBeats).mockImplementation(
        async (_url, tempo) => (180 * tempo) / 60,
      );
      let project = { ...DEMO_PROJECT, tempo: 120 };
      const generated = await invokeMusicGenerate();
      invokeMusicGenerate.mockImplementation(async () => {
        project = { ...project, tempo: 90 };
        return generated;
      });
      const result = await executeChatTool(
        "generateAudio",
        {
          prompt: "Melodic house",
          songLengthSeconds: 180,
          barRange: { startBar: 0, endBar: 4 },
        },
        {
          getStore: () => createInitialStore(project),
          dispatch: vi.fn(),
          getProjectGeneration: () => 0,
        },
      );
      expect(result.seconds).toBe(180);
    });

    it("cuts a longer take to the selected bars", async () => {
      vi.mocked(loadAudioDurationBeats).mockResolvedValue(60);
      const { deps, dispatch } = lyriaDeps();

      const result = await executeChatTool(
        "generateAudio",
        { prompt: "Warm pad", barRange: { startBar: 0, endBar: 4 } },
        deps,
      );

      expect(result.alignment).toMatchObject({ defaultMode: "trim" });
      const patches = dispatch.mock.calls[0]![0].transaction.takes[0].patches;
      expect(patches.at(-1).clip.durationBeats).toBe(16);
      // The prompt describes all of the 45 seconds that Lyria writes.
      const { prompt } = invokeMusicGenerate.mock.calls[0]![0];
      const bars = Math.ceil((45 * DEMO_PROJECT.tempo) / 240);
      expect(prompt).toContain(`${bars} bars`);
    });
  });

  it("caps a Lyria range at five minutes before generating", async () => {
    getMusicProvider.mockResolvedValue({ activeProviderId: "lyria" });
    invokeMusicGenerate.mockRejectedValue(new MusicGenerationError("stop"));
    await executeChatTool(
      "generateAudio",
      { prompt: "Pad", barRange: { startBar: 0, endBar: 900 } },
      {
        getStore: () => createInitialStore(DEMO_PROJECT),
        dispatch: vi.fn(),
        getProjectGeneration: () => 0,
      },
    );
    const request = invokeMusicGenerate.mock.calls[0]![0];
    expect(request.musicLengthMs).toBeLessThanOrEqual(300_000);
    expect(request.prompt).not.toContain("900 bars");
  });

  it("does not generate when the project changes during the provider lookup", async () => {
    let projectGeneration = 0;
    getMusicProvider.mockImplementation(async () => {
      projectGeneration = 1;
      return { activeProviderId: "lyria" };
    });
    const result = await executeChatTool(
      "generateAudio",
      { prompt: "Pad" },
      {
        getStore: () => createInitialStore(DEMO_PROJECT),
        dispatch: vi.fn(),
        getProjectGeneration: () => projectGeneration,
      },
    );
    expect(result).toMatchObject({ status: "cancelled" });
    expect(invokeMusicGenerate).not.toHaveBeenCalled();
  });

  it("writes a full song with the user's words on ElevenLabs", async () => {
    invokeMusicGenerate.mockResolvedValue({
      assetPath: "assets/generated.mp3",
      url: "composer-asset://generated.mp3",
      name: "generated.mp3",
      generationSuccess: {
        clientRequestId: REQUEST_ID,
        generationMode: "prompt",
        providerPrompt: "Indie folk",
      },
    });
    // Eight minutes, far past the end of the project.
    const songBeats = (480 * DEMO_PROJECT.tempo) / 60;
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(songBeats);
    const dispatch = vi.fn();

    const result = await executeChatTool(
      "generateAudio",
      {
        prompt: "Indie folk",
        lyrics: "Paper boats",
        songLengthSeconds: 480,
        barRange: { startBar: 0, endBar: 4 },
      },
      {
        getStore: () => createInitialStore(DEMO_PROJECT),
        dispatch,
        getProjectGeneration: () => 0,
      },
    );

    expect(invokeMusicGenerate.mock.calls[0]![0]).toMatchObject({
      lyrics: "Paper boats",
      forceInstrumental: false,
    });
    expect(result).toMatchObject({
      status: "audio-generated",
      seconds: 480,
      madeWith: "ElevenLabs · about $1.20",
    });
    const { patches } = dispatch.mock.calls[0]![0].transaction.takes[0];
    expect(patches[0]).toEqual({
      type: "extendProject",
      lengthBars: Math.ceil(songBeats / 4),
    });
  });

  it("gives ChatGPT Sound only the description of a voice, which speaks the words", async () => {
    getMusicProvider.mockResolvedValue({ activeProviderId: "codex", configuredProviderIds: ["codex"] });
    invokeMusicGenerate.mockRejectedValue(new MusicGenerationError("Stop here."));
    const deps = { getStore: () => createInitialStore(DEMO_PROJECT), dispatch: vi.fn(), getProjectGeneration: () => 0 };
    const input = { prompt: " A low radio voice ", barRange: { startBar: 0, endBar: 4 } };
    await executeChatTool("generateAudio", { ...input, lyrics: "Stay with us." }, deps);
    await executeChatTool("generateAudio", input, deps);

    const [[spoken], [played]] = invokeMusicGenerate.mock.calls;
    expect(spoken).toMatchObject({ prompt: "A low radio voice", lyrics: "Stay with us.", forceInstrumental: false });
    expect(played).toMatchObject({ prompt: expect.stringContaining("BPM"), forceInstrumental: true });
  });

  it("points a song that is too long for Lyria to a composition plan", async () => {
    getMusicProvider.mockResolvedValue({ activeProviderId: "lyria", configuredProviderIds: ["lyria", "elevenlabs"] });
    const result = await executeChatTool(
      "generateAudio",
      { prompt: "Melodic house", songLengthSeconds: 480 },
      {
        getStore: () => createInitialStore(DEMO_PROJECT),
        dispatch: vi.fn(),
        getProjectGeneration: () => 0,
      },
    );

    expect(result.error).toContain("draftCompositionPlan");
    expect(invokeMusicGenerate).not.toHaveBeenCalled();
  });

  it("offers no plan for a song that is too long for ElevenLabs on credits", async () => {
    getMusicProvider.mockResolvedValue({
      activeProviderId: "elevenlabs",
      configuredProviderIds: ["lyria", "elevenlabs"],
      newSongsOnlyIds: ["elevenlabs"],
    });
    const result = await executeChatTool(
      "generateAudio",
      { prompt: "Melodic house", songLengthSeconds: 480 },
      {
        getStore: () => createInitialStore(DEMO_PROJECT),
        dispatch: vi.fn(),
        getProjectGeneration: () => 0,
      },
    );

    expect(result.error).toMatch(/up to 300 seconds from a prompt\.$/);
    expect(invokeMusicGenerate).not.toHaveBeenCalled();
  });
});

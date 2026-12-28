// @vitest-environment jsdom
import { MusicGenerationError } from "@composer/ai-music/errors";
import "../../../test/setup-react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { UNAVAILABLE_BEAT_DETECTION_EVIDENCE } from "@composer/song/audio-clip-alignment";
import { DEMO_PROJECT } from "@composer/song/demo";
import { createEmptyAudioTrack, DEFAULT_AUDIO_CLIP_FIELDS } from "@composer/song";
import type { SampleProfile } from "@composer/song/sample-profile";
import { createInitialStore } from "@composer/song/store";
import { cancelTrackedMusicRequests } from "@/lib/music/music-request-tracker";
import { listenToSample } from "@/lib/sample-profile/listen-to-sample";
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

vi.mock("@/lib/sample-profile/listen-to-sample", () => ({ listenToSample: vi.fn() }));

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

  describe("fitting audio that is not uploaded", () => {
    const heard: SampleProfile = {
      assetPath: "assets/loop.wav",
      startSeconds: 0,
      endSeconds: 8,
      fileSeconds: 8,
      key: { root: "G", scale: "minor", confidence: 0.9 },
      chords: [
        { root: "G", quality: "minor", startSeconds: 0, endSeconds: 8, confidence: 0.9 },
      ],
      bass: [],
      drums: [],
    };

    function fitDeps({ assetPath = heard.assetPath, isHeard = true } = {}) {
      const track = createEmptyAudioTrack("Loop");
      const clip = {
        ...DEFAULT_AUDIO_CLIP_FIELDS,
        id: "loop",
        trackId: track.id,
        name: "Loop",
        startBeat: 0,
        durationBeats: 16,
        assetPath,
        locked: false,
        ...(isHeard ? { sampleProfile: heard } : {}),
      };
      const store = createInitialStore({
        ...DEMO_PROJECT,
        tempo: 120,
        tracks: [{ ...track, clips: [clip] }],
        selection: { ...DEMO_PROJECT.selection, trackIds: [track.id], clipIds: [clip.id] },
      });
      return { getStore: () => store, dispatch: vi.fn(), getProjectGeneration: () => 0 };
    }

    const input = {
      prompt: "x".repeat(1_600),
      barRange: { startBar: 0, endBar: 4 },
      fit: { clipIds: ["loop"], follow: ["chords"] },
    };

    it("tells the music model the recording's key and chords", async () => {
      invokeMusicGenerate.mockResolvedValue({
        assetPath: "assets/generated.mp3",
        url: "composer-asset://generated.mp3",
        name: "generated.mp3",
        generationSuccess: { clientRequestId: REQUEST_ID, generationMode: "prompt" },
      });
      const result = await executeChatTool("generateAudio", input, fitDeps());
      const { prompt } = invokeMusicGenerate.mock.calls[0]![0];
      expect(prompt).toContain("120 BPM in G natural minor");
      expect(prompt).toContain("one entry per bar: Gm.");
      expect(prompt.length).toBeLessThanOrEqual(2_000);
      expect(result).toMatchObject({
        status: "audio-generated",
        targetTrack: expect.stringMatching(/new track/),
        fittedTo: { key: "G minor", chords: { bars: "1: Gm, 2: Gm, 3: Gm, 4: Gm" } },
      });
    });

    it("pays for nothing when a clip is missing or comes from Splice", async () => {
      const missing = { ...input, fit: { ...input.fit, clipIds: ["gone"] } };
      expect(await executeChatTool("generateAudio", missing, fitDeps())).toMatchObject({ ok: false });
      const splice = await executeChatTool("generateAudio", input, fitDeps({ assetPath: "assets/splice/loop.wav" }));
      expect(splice.error).toMatch(/Splice/);
      expect(invokeMusicGenerate).not.toHaveBeenCalled();
    });

    it("pays for nothing when the user stops it while Composer listens", async () => {
      window.composer.music = { cancel: vi.fn() } as never;
      vi.mocked(listenToSample).mockImplementation(async () => {
        cancelTrackedMusicRequests();
        return { profile: heard, problem: "Stopped before the bass and drums." };
      });
      const result = await executeChatTool("generateAudio", input, fitDeps({ isHeard: false }));
      expect(listenToSample).toHaveBeenCalledOnce();
      expect(result.status).toBe("cancelled");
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
        { prompt: "Indie folk", songLengthSeconds: 180, lyrics },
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

  it("points a song that is too long for Lyria to a composition plan", async () => {
    getMusicProvider.mockResolvedValue({ activeProviderId: "lyria" });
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
});

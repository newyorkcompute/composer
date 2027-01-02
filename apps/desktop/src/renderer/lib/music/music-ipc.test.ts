import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createGenerationCompositionPlan } from "@composer/song/composition-plan";
import { MAX_MUSIC_UPLOAD_BYTES } from "@composer/cloud/music-contract";
import {
  invokeMusicAddLayer,
  invokeMusicGenerate,
  invokeMusicGenerateWithReference,
  invokeMusicInpaint,
  invokeMusicPlan,
  MusicCancelledError,
} from "./music-ipc";
import {
  getOwnedMusicProgressRequestIdsForTest,
  resetMusicProgressStoreForTest,
} from "./music-progress-store";
import {
  cancelTrackedMusicRequests,
  getTrackedMusicRequestIdsForTest,
} from "./music-request-tracker";

vi.mock("@/lib/audio/encode-song", () => ({
  encodeSong: async (_wav: Uint8Array, format: string) => new TextEncoder().encode(format),
}));

function installComposerMock(): void {
  globalThis.window = {
    composer: {
      music: {
        generate: vi.fn(),
        generateWithReference: vi.fn(),
        addLayer: vi.fn(),
        inpaint: vi.fn(),
        extend: vi.fn(),
        plan: vi.fn(),
        cancel: vi.fn().mockResolvedValue(undefined),
        onProgress: vi.fn(() => () => {}),
      },
    },
  } as unknown as Window & typeof globalThis;
}

describe("music-ipc", () => {
  beforeEach(() => {
    installComposerMock();
    resetMusicProgressStoreForTest();
    cancelTrackedMusicRequests();
  });

  afterEach(() => {
    resetMusicProgressStoreForTest();
    vi.restoreAllMocks();
  });

  it("passes a unique request id to music.generate and tracks it during the call", async () => {
    vi.mocked(window.composer.music.generate).mockImplementation(async (request) => {
      expect(getTrackedMusicRequestIdsForTest()).toEqual([request.requestId]);
      return {
        name: "clip.mp3",
        assetPath: "assets/clip.mp3",
        url: "composer-asset://clip.mp3",
      };
    });

    await invokeMusicGenerate({
      prompt: "Warm pads",
      musicLengthMs: 5000,
      projectGeneration: 0,
    });

    expect(window.composer.music.generate).toHaveBeenCalledOnce();
    const request = vi.mocked(window.composer.music.generate).mock.calls[0]?.[0];
    expect(request?.requestId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(getTrackedMusicRequestIdsForTest()).toEqual([]);
  });

  it("sends Lyria a mix as an M4A only when the WAV is more than our server takes", async () => {
    const addLayer = vi.mocked(window.composer.music.addLayer).mockResolvedValue({} as never);
    const send = (bytes: number) =>
      invokeMusicAddLayer(
        { providerId: "lyria", description: "a bassline", part: "bass", otherParts: "the drums", tempoBpm: 120 },
        async () => ({ wav: new Uint8Array(bytes), durationMs: 60_000 }),
        async () => undefined,
      );
    await send(MAX_MUSIC_UPLOAD_BYTES);
    await send(MAX_MUSIC_UPLOAD_BYTES + 1);
    const [fits, tooLarge] = addLayer.mock.calls.map(([{ mix }]) => mix);
    expect(fits!.byteLength).toBe(MAX_MUSIC_UPLOAD_BYTES);
    expect(new TextDecoder().decode(tooLarge)).toBe("m4a");
  });

  it("uses a caller-provided request id when supplied", async () => {
    const requestId = "00000000-0000-4000-8000-000000000099";
    vi.mocked(window.composer.music.generate).mockResolvedValue({
      name: "clip.mp3",
      assetPath: "assets/clip.mp3",
      url: "composer-asset://clip.mp3",
    });

    await invokeMusicGenerate(
      {
        prompt: "Warm pads",
        musicLengthMs: 5000,
        projectGeneration: 0,
      },
      { requestId },
    );

    expect(window.composer.music.generate).toHaveBeenCalledWith(
      expect.objectContaining({ requestId }),
    );
  });

  it("rejects invalid caller-provided request ids", async () => {
    await expect(
      invokeMusicGenerate(
        {
          prompt: "Warm pads",
          musicLengthMs: 5000,
          projectGeneration: 0,
        },
        { requestId: "not-a-uuid" },
      ),
    ).rejects.toThrow();
  });

  it("registers progress ownership only for music.generate", async () => {
    vi.mocked(window.composer.music.generate).mockResolvedValue({
      name: "clip.mp3",
      assetPath: "assets/clip.mp3",
      url: "composer-asset://clip.mp3",
    });
    vi.mocked(window.composer.music.plan).mockResolvedValue(
      createGenerationCompositionPlan([
        {
          text: "Intro",
          durationMs: 5000,
          positiveStyles: ["ambient"],
          negativeStyles: [],
        },
      ]),
    );

    const generatePromise = invokeMusicGenerate({
      prompt: "Warm pads",
      musicLengthMs: 5000,
      projectGeneration: 0,
    });
    expect(getOwnedMusicProgressRequestIdsForTest()).toHaveLength(1);

    await generatePromise;
    expect(getOwnedMusicProgressRequestIdsForTest()).toEqual([]);

    await invokeMusicPlan({
      prompt: "Ambient track",
      musicLengthMs: 5000,
      projectGeneration: 1,
    });
    expect(getOwnedMusicProgressRequestIdsForTest()).toEqual([]);
  });

  it("passes a unique request id to music.plan", async () => {
    vi.mocked(window.composer.music.plan).mockResolvedValue(
      createGenerationCompositionPlan([
        {
          text: "Intro",
          durationMs: 5000,
          positiveStyles: ["ambient"],
          negativeStyles: [],
        },
      ]),
    );

    await invokeMusicPlan({
      prompt: "Ambient track",
      musicLengthMs: 5000,
      projectGeneration: 1,
    });

    expect(window.composer.music.plan).toHaveBeenCalledOnce();
    const request = vi.mocked(window.composer.music.plan).mock.calls[0]?.[0];
    expect(request?.requestId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
  });

  it("maps IPC cancellation failures to MusicCancelledError", async () => {
    vi.mocked(window.composer.music.generate).mockRejectedValue(
      new Error(
        "Error invoking remote method 'music:generate': Music generation was cancelled.",
      ),
    );

    await expect(
      invokeMusicGenerate({
        prompt: "Warm pads",
        musicLengthMs: 5000,
        projectGeneration: 0,
      }),
    ).rejects.toBeInstanceOf(MusicCancelledError);
  });

  it("passes through generation success metadata from IPC", async () => {
    vi.mocked(window.composer.music.generate).mockResolvedValue({
      name: "clip.mp3",
      assetPath: "assets/clip.mp3",
      url: "composer-asset://clip.mp3",
      generationSuccess: {
        clientRequestId: "00000000-0000-4000-8000-000000000099",
        generationMode: "prompt",
        providerPrompt: "Warm pads",
        providerRequestId: "req-abc",
      },
    });

    const imported = await invokeMusicGenerate({
      prompt: "Warm pads",
      musicLengthMs: 5000,
      projectGeneration: 0,
    });

    expect(imported.generationSuccess).toEqual({
      clientRequestId: "00000000-0000-4000-8000-000000000099",
      generationMode: "prompt",
      providerPrompt: "Warm pads",
      providerRequestId: "req-abc",
    });
  });

  it("rehydrates provider failure envelopes into MusicGenerationError", async () => {
    const correctedPlan = createGenerationCompositionPlan([
      {
        text: "Safer intro",
        durationMs: 5000,
        positiveStyles: ["ambient"],
        negativeStyles: ["harsh"],
      },
    ]);
    vi.mocked(window.composer.music.generate).mockResolvedValue({
      kind: "music-provider-failure",
      message:
        "ElevenLabs rejected the composition plan and provided a corrected suggestion. (Request ID: req-plan)",
      requestId: "req-plan",
      promptSuggestion: "Use original styles only.",
      compositionPlanSuggestion: correctedPlan,
      retryAfterMs: 15_000,
    });

    await expect(
      invokeMusicGenerate({
        prompt: "Beatles-style beat",
        musicLengthMs: 8000,
        projectGeneration: 0,
      }),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message:
        "ElevenLabs rejected the composition plan and provided a corrected suggestion. (Request ID: req-plan)",
      requestId: "req-plan",
      promptSuggestion: "Use original styles only.",
      compositionPlanSuggestion: correctedPlan,
      retryAfterMs: 15_000,
    });
  });

  it("rehydrates plan provider failures with corrected plans", async () => {
    const correctedPlan = createGenerationCompositionPlan([
      {
        text: "Safer intro",
        durationMs: 5000,
        positiveStyles: ["ambient"],
        negativeStyles: [],
      },
    ]);
    vi.mocked(window.composer.music.plan).mockResolvedValue({
      kind: "music-provider-failure",
      message: "ElevenLabs rejected the music generation request.",
      compositionPlanSuggestion: correctedPlan,
    });

    await expect(
      invokeMusicPlan({
        prompt: "Ambient track",
        musicLengthMs: 5000,
        projectGeneration: 0,
      }),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      compositionPlanSuggestion: correctedPlan,
    });
  });

  it("passes a unique request id to music.inpaint and tracks it during the call", async () => {
    vi.mocked(window.composer.music.inpaint).mockImplementation(async (request) => {
      expect(getTrackedMusicRequestIdsForTest()).toEqual([request.requestId]);
      return {
        name: "inpaint.mp3",
        assetPath: "assets/inpaint.mp3",
        url: "composer-asset://inpaint.mp3",
      };
    });

    await invokeMusicInpaint({
      assetPath: "assets/clip.mp3",
      sourceWindowMs: { startMs: 0, endMs: 10_000 },
      replaceRangeMs: { startMs: 3_000, endMs: 6_000 },
      replacement: {
        text: "[Edit]",
        positiveStyles: ["warm"],
        negativeStyles: [],
      },
      projectGeneration: 0,
    });

    expect(window.composer.music.inpaint).toHaveBeenCalledOnce();
    expect(getTrackedMusicRequestIdsForTest()).toEqual([]);
  });

  it("maps inpaint IPC cancellation failures to MusicCancelledError", async () => {
    vi.mocked(window.composer.music.inpaint).mockRejectedValue(
      new Error(
        "Error invoking remote method 'music:inpaint': Music generation was cancelled.",
      ),
    );

    await expect(
      invokeMusicInpaint({
        assetPath: "assets/clip.mp3",
        sourceWindowMs: { startMs: 0, endMs: 10_000 },
        replaceRangeMs: { startMs: 3_000, endMs: 6_000 },
        replacement: {
          text: "[Edit]",
          positiveStyles: ["warm"],
          negativeStyles: [],
        },
        projectGeneration: 0,
      }),
    ).rejects.toBeInstanceOf(MusicCancelledError);
  });

  describe("preparing a reference upload", () => {
    const request = {
      assetPath: "assets/clip.mp3",
      referenceRangeMs: { startMs: 0, endMs: 4000 },
      outputDurationMs: 4000,
      generation: { text: "Pad", positiveStyles: [], negativeStyles: [] },
      conditionStrength: "medium" as const,
      projectGeneration: 0,
    };
    const upload = {
      wav: new Uint8Array([1]),
      referenceRangeMs: { startMs: 0, endMs: 4000 },
    };

    it("sends the prepared audio with the request", async () => {
      await invokeMusicGenerateWithReference(request, async () => upload);
      expect(
        window.composer.music.generateWithReference,
      ).toHaveBeenCalledWith(expect.objectContaining({ upload }));
    });

    it("sends nothing when the user presses Stop while it is prepared", async () => {
      await expect(
        invokeMusicGenerateWithReference(request, async () => {
          cancelTrackedMusicRequests();
          return upload;
        }),
      ).rejects.toBeInstanceOf(MusicCancelledError);
      expect(
        window.composer.music.generateWithReference,
      ).not.toHaveBeenCalled();
    });
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  invokeMusicGenerate,
  invokeMusicPlan,
  MusicCancelledError,
} from "./music-ipc";
import {
  cancelTrackedMusicRequests,
  getTrackedMusicRequestIdsForTest,
} from "./music-request-tracker";

function installComposerMock(): void {
  globalThis.window = {
    composer: {
      music: {
        generate: vi.fn(),
        plan: vi.fn(),
        cancel: vi.fn().mockResolvedValue(undefined),
      },
    },
  } as unknown as Window & typeof globalThis;
}

describe("music-ipc", () => {
  beforeEach(() => {
    installComposerMock();
    cancelTrackedMusicRequests();
  });

  afterEach(() => {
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

  it("passes a unique request id to music.plan", async () => {
    vi.mocked(window.composer.music.plan).mockResolvedValue({
      chunks: [
        {
          text: "Intro",
          durationMs: 5000,
          positiveStyles: ["ambient"],
          negativeStyles: [],
        },
      ],
    });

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
    const correctedPlan = {
      chunks: [
        {
          text: "Safer intro",
          durationMs: 5000,
          positiveStyles: ["ambient"],
          negativeStyles: ["harsh"],
        },
      ],
    };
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
    const correctedPlan = {
      chunks: [
        {
          text: "Safer intro",
          durationMs: 5000,
          positiveStyles: ["ambient"],
          negativeStyles: [],
        },
      ],
    };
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
});

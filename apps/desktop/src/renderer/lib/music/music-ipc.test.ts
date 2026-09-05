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
});

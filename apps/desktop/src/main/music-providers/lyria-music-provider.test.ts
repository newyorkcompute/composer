import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lyria-music-service", async () => {
  const actual = await vi.importActual<typeof import("../lyria-music-service")>(
    "../lyria-music-service",
  );
  return {
    ...actual,
    generateLyriaMusic: vi.fn(),
  };
});

import { generateLyriaMusic } from "../lyria-music-service";
import { MusicCapabilityUnsupportedError } from "./music-audio-provider";
import { LyriaMusicProvider } from "./lyria-music-provider";

describe("LyriaMusicProvider", () => {
  const signal = new AbortController().signal;
  const generate = vi.mocked(generateLyriaMusic);

  beforeEach(() => {
    generate.mockReset();
  });

  it("rejects composition plans and stem separation", async () => {
    const provider = new LyriaMusicProvider({
      settings: { resolveApiKey: vi.fn() } as never,
    });

    await expect(
      provider.draftPlan(
        {
          prompt: "Song",
          musicLengthMs: 30_000,
          projectGeneration: 1,
          requestId: "00000000-0000-4000-8000-000000000003",
        },
        { signal },
      ),
    ).rejects.toBeInstanceOf(MusicCapabilityUnsupportedError);

    await expect(
      provider.separateStems(
        {
          requestId: "00000000-0000-4000-8000-000000000002",
          projectGeneration: 1,
          assetPath: "assets/a.mp3",
          confirmCost: false,
        },
        { signal },
      ),
    ).rejects.toBeInstanceOf(MusicCapabilityUnsupportedError);
  });

  it("requires upload confirmation before editing a clip-model song", async () => {
    const provider = new LyriaMusicProvider({
      settings: { resolveApiKey: vi.fn() } as never,
    });

    await expect(
      provider.inpaint(
        {
          requestId: "00000000-0000-4000-8000-000000000004",
          projectGeneration: 1,
          assetPath: "assets/clip.mp3",
          providerSongId: "clip-interaction",
          sourceModelId: "lyria-3-clip-preview",
          sourceWindowMs: { startMs: 0, endMs: 30_000 },
          replaceRangeMs: { startMs: 5_000, endMs: 10_000 },
          replacement: {
            text: "Warmer tone",
            positiveStyles: [],
            negativeStyles: [],
          },
          confirmUploadCost: false,
        },
        { signal },
      ),
    ).resolves.toMatchObject({
      kind: "music-inpaint-confirmation-required",
      requiresUpload: true,
    });
    expect(generate).not.toHaveBeenCalled();
  });

  it("chains lyria-4 turns without uploading audio", async () => {
    generate.mockResolvedValue({
      audio: new Uint8Array([1, 2, 3]),
      metadata: {
        clientRequestId: "00000000-0000-4000-8000-000000000005",
        generationMode: "inpaint",
        provider: "lyria",
        modelId: "lyria-4",
      },
    });
    const provider = new LyriaMusicProvider({
      settings: { resolveApiKey: vi.fn().mockResolvedValue("gem-test") } as never,
    });

    await provider.inpaint(
      {
        requestId: "00000000-0000-4000-8000-000000000005",
        projectGeneration: 1,
        assetPath: "assets/song.mp3",
        providerSongId: "song-interaction",
        sourceModelId: "lyria-4",
        sourceWindowMs: { startMs: 0, endMs: 90_000 },
        replaceRangeMs: { startMs: 40_000, endMs: 55_000 },
        replacement: {
          text: "Guitar solo",
          positiveStyles: [],
          negativeStyles: [],
        },
        confirmUploadCost: false,
      },
      { signal },
    );

    expect(generate).toHaveBeenCalledWith(
      expect.objectContaining({
        previousInteractionId: "song-interaction",
        model: "lyria-4",
        generationMode: "inpaint",
      }),
      expect.objectContaining({ apiKey: "gem-test" }),
    );
  });
});

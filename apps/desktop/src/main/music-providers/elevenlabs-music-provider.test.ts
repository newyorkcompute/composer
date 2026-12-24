import { beforeEach, describe, expect, it, vi } from "vitest";

const generateMusicWithDetailedStream = vi.fn();
const draftCompositionPlan = vi.fn();
const inpaintMusic = vi.fn();
const extendMusic = vi.fn();
const generateMusicWithReference = vi.fn();
const separateMusicStems = vi.fn();

vi.mock("../music-service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../music-service")>();
  return {
    ...actual,
    generateMusicWithDetailedStream,
    draftCompositionPlan,
    inpaintMusic,
    extendMusic,
    generateMusicWithReference,
    separateMusicStems,
  };
});

describe("ElevenLabsMusicProvider", () => {
  const resolveApiKey = vi.fn();
  const resolveForGeneration = vi.fn();
  const signal = new AbortController().signal;

  beforeEach(() => {
    vi.clearAllMocks();
    resolveApiKey.mockResolvedValue("xi-test");
    resolveForGeneration.mockResolvedValue(null);
    generateMusicWithDetailedStream.mockResolvedValue({
      audio: new Uint8Array([1]),
      metadata: {
        clientRequestId: "00000000-0000-4000-8000-000000000001",
        generationMode: "prompt",
        providerPrompt: "Warm pads",
      },
    });
  });

  it("forwards generate through music-service with resolved credentials", async () => {
    const { ElevenLabsMusicProvider } = await import(
      "./elevenlabs-music-provider"
    );
    const provider = new ElevenLabsMusicProvider({
      settings: { resolveApiKey } as never,
      finetuneSelection: { resolveForGeneration } as never,
    });

    await provider.generate(
      {
        prompt: "Warm pads",
        musicLengthMs: 5000,
        projectGeneration: 1,
        requestId: "00000000-0000-4000-8000-000000000001",
      },
      { signal },
    );

    expect(resolveApiKey).toHaveBeenCalledOnce();
    expect(generateMusicWithDetailedStream).toHaveBeenCalledOnce();
    const deps = generateMusicWithDetailedStream.mock.calls[0]?.[1];
    expect(deps?.env?.ELEVENLABS_API_KEY).toBe("xi-test");
    expect(deps?.signal).toBe(signal);
  });

  it("omits finetune selection for stem separation and plan draft", async () => {
    const { ElevenLabsMusicProvider } = await import(
      "./elevenlabs-music-provider"
    );
    const provider = new ElevenLabsMusicProvider({
      settings: { resolveApiKey } as never,
      finetuneSelection: { resolveForGeneration } as never,
    });
    separateMusicStems.mockResolvedValue({
      kind: "music-stem-separation-confirmation-required",
      message: "confirm",
    });
    draftCompositionPlan.mockResolvedValue({ chunks: [] });

    await provider.separateStems(
      {
        requestId: "00000000-0000-4000-8000-000000000002",
        projectGeneration: 1,
        assetPath: "assets/a.mp3",
        confirmCost: false,
      },
      { signal },
    );
    await provider.draftPlan(
      {
        prompt: "Song",
        musicLengthMs: 30_000,
        projectGeneration: 1,
        requestId: "00000000-0000-4000-8000-000000000003",
      },
      { signal },
    );

    expect(resolveForGeneration).not.toHaveBeenCalled();
    expect(separateMusicStems).toHaveBeenCalledOnce();
    expect(draftCompositionPlan).toHaveBeenCalledOnce();
  });

  it.each([
    ["lyria-4", undefined],
    ["music_v2_5", "stored-song"],
    [undefined, "stored-song"],
  ])("for a clip made with %s, uses the song ID %s", async (model, songId) => {
    const { ElevenLabsMusicProvider } = await import(
      "./elevenlabs-music-provider"
    );
    const provider = new ElevenLabsMusicProvider({
      settings: { resolveApiKey: vi.fn() } as never,
      finetuneSelection: { resolveForGeneration: vi.fn() } as never,
    });
    const session = { signal: new AbortController().signal };
    const source = { providerSongId: "stored-song", sourceModelId: model };

    await provider.inpaint(source as never, session);
    await provider.extend(source as never, session);
    await provider.generateWithReference(source as never, session);

    for (const call of [inpaintMusic, extendMusic, generateMusicWithReference]) {
      expect(call.mock.lastCall![0].providerSongId).toBe(songId);
    }
  });
});

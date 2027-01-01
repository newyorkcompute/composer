import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@composer/ai-music/lyria", async () => {
  const actual = await vi.importActual<typeof import("@composer/ai-music/lyria")>(
    "@composer/ai-music/lyria",
  );
  return {
    ...actual,
    generateLyriaMusic: vi.fn(),
  };
});

import { generateLyriaMusic } from "@composer/ai-music/lyria";
import { LyriaRequestError } from "@composer/ai-music/lyria-request-error";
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
        },
        { signal },
      ),
    ).rejects.toBeInstanceOf(MusicCapabilityUnsupportedError);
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
        sourceLyrics: "[Verse]\nPaper boats",
        sourceWindowMs: { startMs: 0, endMs: 90_000 },
        replaceRangeMs: { startMs: 40_000, endMs: 55_000 },
        replacement: {
          text: "Guitar solo",
          positiveStyles: [],
          negativeStyles: [],
        },
      },
      { signal },
    );

    expect(generate).toHaveBeenCalledWith(
      expect.objectContaining({
        previousInteractionId: "song-interaction",
        sourceLyrics: "[Verse]\nPaper boats",
        prompt: expect.stringContaining("Between 0:39 and 0:56, replace"),
        generationMode: "inpaint",
      }),
      expect.objectContaining({ apiKey: "gem-test" }),
    );
  });

  it.each([
    ["fLaC", "audio/flac"],
    ["OggS", "audio/ogg"],
    ["ID3 ", "audio/mpeg"],
  ])("says what kind of file it uploads: %s", async (signature, mimeType) => {
    generate.mockResolvedValue({ audio: new Uint8Array(), metadata: {} } as never);
    const provider = new LyriaMusicProvider({
      settings: { resolveApiKey: vi.fn().mockResolvedValue("gem-test") } as never,
    });
    await provider.inpaint(
      {
        requestId: "00000000-0000-4000-8000-000000000007",
        projectGeneration: 1,
        assetPath: "assets/clip.any",
        sourceWindowMs: { startMs: 0, endMs: 30_000 },
        replaceRangeMs: { startMs: 5_000, endMs: 10_000 },
        replacement: { text: "Warmer tone", positiveStyles: [], negativeStyles: [] },
      },
      { signal, readAsset: vi.fn().mockResolvedValue(Buffer.from(signature)) },
    );
    expect(generate.mock.calls[0]![0].audioReference?.mimeType).toBe(mimeType);
  });

  it("uploads a clip from the older model, which has no session to continue", async () => {
    generate.mockResolvedValue({
      audio: new Uint8Array([1, 2, 3]),
      metadata: {
        clientRequestId: "00000000-0000-4000-8000-000000000006",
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
        requestId: "00000000-0000-4000-8000-000000000006",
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
      },
      {
        signal,
        readAsset: vi.fn().mockResolvedValue(new Uint8Array([9, 9])),
      },
    );

    expect(generate).toHaveBeenCalledWith(
      expect.objectContaining({
        generationMode: "inpaint",
        musicLengthMs: 30_000,
      }),
      expect.objectContaining({ apiKey: "gem-test" }),
    );
  });

  it("floors short reference outputs to the lyria-4 duration minimum", async () => {
    generate.mockResolvedValue({
      audio: new Uint8Array([1, 2, 3]),
      metadata: {
        clientRequestId: "00000000-0000-4000-8000-000000000007",
        generationMode: "referenceConditioning",
        provider: "lyria",
        modelId: "lyria-4",
      },
    });
    const provider = new LyriaMusicProvider({
      settings: { resolveApiKey: vi.fn().mockResolvedValue("gem-test") } as never,
    });

    await provider.generateWithReference(
      {
        requestId: "00000000-0000-4000-8000-000000000007",
        projectGeneration: 1,
        assetPath: "assets/clip.mp3",
        referenceRangeMs: { startMs: 60_000, endMs: 68_000 },
        upload: {
          wav: new Uint8Array([7]),
          referenceRangeMs: { startMs: 0, endMs: 8_000 },
        },
        outputDurationMs: 8_000,
        generation: {
          text: "Match this groove",
          positiveStyles: [],
          negativeStyles: [],
        },
        conditionStrength: "medium",
      },
      {
        signal,
        readAsset: vi.fn().mockResolvedValue(new Uint8Array([9, 9])),
      },
    );

    expect(generate).toHaveBeenCalledWith(
      expect.objectContaining({
        generationMode: "referenceConditioning",
        musicLengthMs: 45_000,
      }),
      expect.objectContaining({ apiKey: "gem-test" }),
    );
    const input = generate.mock.calls[0]![0];
    expect(input.forceInstrumental).not.toBe(false);
    expect(input.prompt).toContain("between 0:00 and 0:08");
    expect(input.audioReference?.bytes).toEqual(new Uint8Array([7]));
  });

  describe("editing a song whose session expired", () => {
    const readAsset = vi.fn();
    const edit = () =>
      new LyriaMusicProvider({
        settings: { resolveApiKey: vi.fn().mockResolvedValue("gem-test") } as never,
      }).inpaint(
        {
          requestId: "00000000-0000-4000-8000-000000000008",
          projectGeneration: 1,
          assetPath: "assets/song.wav",
          providerSongId: "old-song",
          sourceModelId: "lyria-4",
          sourceWindowMs: { startMs: 0, endMs: 90_000 },
          replaceRangeMs: { startMs: 40_000, endMs: 55_000 },
          replacement: { text: "Solo", positiveStyles: [], negativeStyles: [] },
        },
        { signal, readAsset },
      );
    const failure = (code?: string) =>
      new LyriaRequestError({
        code,
        httpStatus: 400,
        uploadedAudio: false,
        chained: true,
      });

    beforeEach(() => {
      readAsset.mockReset().mockResolvedValue(Buffer.from("RIFF....WAVE"));
    });

    it("uploads the clip instead", async () => {
      const result = { audio: new Uint8Array([1]), metadata: {} } as never;
      generate.mockRejectedValueOnce(failure()).mockResolvedValueOnce(result);
      expect(await edit()).toBe(result);
      const upload = generate.mock.calls[1]![0];
      expect(upload.previousInteractionId).toBeUndefined();
      expect(upload.audioReference?.mimeType).toBe("audio/wav");
    });

    it("does not upload after a blocked request", async () => {
      generate.mockRejectedValueOnce(failure("recitation"));
      await expect(edit()).rejects.toThrow("copyright filter");
      expect(generate).toHaveBeenCalledOnce();
    });
  });

  describe("making a song longer", () => {
    const extend = (overrides: object, readAsset?: () => Promise<Buffer>) =>
      new LyriaMusicProvider({
        settings: { resolveApiKey: vi.fn().mockResolvedValue("gem-test") } as never,
      }).extend(
        {
          requestId: "00000000-0000-4000-8000-000000000010",
          projectGeneration: 1,
          assetPath: "assets/song.wav",
          providerSongId: "song",
          sourceModelId: "lyria-4",
          sourceProviderId: "lyria",
          place: "end",
          atMs: 90_000,
          sourceWindowMs: { startMs: 0, endMs: 90_000 },
          fileMs: 91_000,
          addedMs: 15_360,
          prompt: "a final chorus",
          ...overrides,
        },
        { signal, readAsset },
      );

    it("passes the clip and its place in the file on", async () => {
      generate.mockResolvedValueOnce({ audio: new Uint8Array([1]), metadata: {} } as never);
      await extend({});
      expect(generate.mock.calls[0]![0]).toMatchObject({
        prompt: expect.stringMatching(/^a final chorus\nExtend the song by 16 seconds.*from 1:30/),
        previousInteractionId: "song",
        musicLengthMs: 106_360,
      });
    });

    it("says how much still fits before spending anything", async () => {
      await expect(extend({ fileMs: 290_000 })).rejects.toThrow("add up to 10 seconds");
      await expect(extend({ fileMs: 299_000 })).rejects.toThrow("cannot add more");
      expect(generate).not.toHaveBeenCalled();
    });

    it.each([
      { providerSongId: undefined },
      { providerSongId: "clip-interaction", sourceModelId: "lyria-3-clip-preview" },
    ])("uploads a clip that Lyria can't continue: %o", async (source) => {
      generate.mockResolvedValueOnce({ audio: new Uint8Array([1]), metadata: {} } as never);
      const readAsset = vi.fn().mockResolvedValue(Buffer.from("RIFF....WAVE"));
      await extend(source, readAsset);
      expect(readAsset).toHaveBeenCalledExactlyOnceWith("assets/song.wav", signal);
      const sent = generate.mock.calls[0]![0];
      expect(sent.previousInteractionId).toBeUndefined();
      expect(sent.audioReference?.mimeType).toBe("audio/wav");
    });
  });

  it("adds a layer from the mix of the selected bars", async () => {
    const reply = (audio: number, providerSongId: string) => ({
      audio: new Uint8Array([audio]),
      metadata: {
        clientRequestId: "00000000-0000-4000-8000-000000000009",
        generationMode: "referenceConditioning" as const,
        provider: "lyria" as const,
        modelId: "lyria-4" as const,
        providerSongId,
      },
    });
    generate
      .mockResolvedValueOnce(reply(1, "arrangement"))
      .mockResolvedValueOnce(reply(2, "solo"));
    const mix = new Uint8Array([1, 2, 3]);

    const result = await new LyriaMusicProvider({
      settings: { resolveApiKey: vi.fn(async () => "key") } as never,
    }).addLayer(
      {
        requestId: "00000000-0000-4000-8000-000000000009",
        description: "a warm analog bassline",
        part: "synth bass",
        otherParts: "the drums and the plucked synth",
        providerId: "lyria",
        mix,
        durationMs: 16_000,
        tempoBpm: 123,
      },
      { signal },
    );

    expect(generate.mock.calls[0]![0].audioReference?.bytes).toBe(mix);
    expect(result).toEqual({
      arrangement: new Uint8Array([1]),
      layer: new Uint8Array([2]),
      generationSuccess: expect.objectContaining({ providerSongId: "solo" }),
    });
  });
});

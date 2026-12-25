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

import { MusicCancelledError } from "@composer/ai-music/errors";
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
      message: expect.stringContaining("has vocals, Lyria cannot edit it"),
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
        sourceLyrics: "[Verse]\nPaper boats",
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
        sourceLyrics: "[Verse]\nPaper boats",
        prompt: expect.stringContaining("Between 0:39 and 0:56, replace"),
        generationMode: "inpaint",
      }),
      expect.objectContaining({ apiKey: "gem-test" }),
    );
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
        confirmUploadCost: true,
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
        confirmUploadCost: true,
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
    const edit = (confirmUploadCost: boolean) =>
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
          confirmUploadCost,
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
      readAsset.mockReset().mockResolvedValue(new Uint8Array([9]));
    });

    it("asks before uploading the clip", async () => {
      generate.mockRejectedValueOnce(failure());
      expect(await edit(false)).toMatchObject({
        requiresUpload: true,
        message: expect.stringMatching(
          /55 days.*has vocals, Lyria can no longer edit it/,
        ),
      });
      expect(readAsset).not.toHaveBeenCalled();
      expect(generate).toHaveBeenCalledOnce();
    });

    it("uploads the clip once the user agrees", async () => {
      const result = { audio: new Uint8Array([1]), metadata: {} } as never;
      generate.mockRejectedValueOnce(failure()).mockResolvedValueOnce(result);
      expect(await edit(true)).toBe(result);
      const upload = generate.mock.calls[1]![0];
      expect(upload.previousInteractionId).toBeUndefined();
      expect(upload.audioReference?.mimeType).toBe("audio/wav");
    });

    it("does not upload after a blocked request", async () => {
      generate.mockRejectedValueOnce(failure("recitation"));
      await expect(edit(true)).rejects.toThrow("copyright filter");
      expect(generate).toHaveBeenCalledOnce();
    });
  });

  describe("making a song longer", () => {
    const extend = (overrides: object) =>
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
          confirmUploadCost: false,
          ...overrides,
        },
        { signal },
      );

    it.each([
      [{}, "Extend the song by 16 seconds with this, carrying straight on from 1:30"],
      [{ place: "start", atMs: 0 }, "Add this as an intro of 16 seconds before 0:00"],
      [{ place: "middle", atMs: 32_000 }, "Insert this as a new 16-second section at 0:32"],
      // The clip plays only part of its file, so Lyria's version has more music there.
      [{ atMs: 40_000 }, "Insert this as a new 16-second section at 0:40"],
      [{ place: "start", atMs: 20_000 }, "Insert this as a new 16-second section at 0:20"],
    ])("continues Lyria's own version: %o", async (overrides, instruction) => {
      generate.mockResolvedValueOnce({ audio: new Uint8Array([1]), metadata: {} } as never);
      await extend(overrides);
      const input = generate.mock.calls[0]![0];
      expect(input.prompt).toMatch(/^a final chorus\n/);
      expect(input.prompt).toContain(instruction);
      expect(input.previousInteractionId).toBe("song");
      expect(input.audioReference).toBeUndefined();
    });

    it("says how much still fits before spending anything", async () => {
      await expect(extend({ fileMs: 290_000 })).rejects.toThrow("add up to 10 seconds");
      await expect(extend({ fileMs: 299_000 })).rejects.toThrow("cannot add more");
      expect(generate).not.toHaveBeenCalled();
    });

    it("asks before uploading a clip that Lyria did not make", async () => {
      expect(await extend({ providerSongId: undefined })).toMatchObject({
        requiresUpload: true,
        message: expect.stringContaining("needs the clip's audio to make it longer"),
      });
      expect(generate).not.toHaveBeenCalled();
    });
  });

  describe("addLayer", () => {
    const request = {
      requestId: "00000000-0000-4000-8000-000000000009",
      description: "a warm analog bassline",
      part: "synth bass",
      otherParts: "the drums and the plucked synth",
      wav: new Uint8Array([1, 2, 3]),
      durationMs: 16_000,
      tempoBpm: 123,
      confirmUploadCost: true as const,
    };
    const reply = (audio: number, providerSongId?: string) => ({
      audio: new Uint8Array([audio]),
      metadata: {
        clientRequestId: request.requestId,
        generationMode: "referenceConditioning" as const,
        provider: "lyria" as const,
        modelId: "lyria-4" as const,
        ...(providerSongId ? { providerSongId } : {}),
      },
    });
    const refusal = (code: string) =>
      new LyriaRequestError({ code, uploadedAudio: false, chained: true });
    const addLayer = (overrides = {}) =>
      new LyriaMusicProvider({
        settings: { resolveApiKey: vi.fn(async () => "key") } as never,
      }).addLayer({ ...request, ...overrides }, { signal });

    it("adds the part to the mix, then asks for it on its own", async () => {
      generate
        .mockResolvedValueOnce(reply(1, "arrangement"))
        .mockResolvedValueOnce(reply(2, "solo"));

      const result = await addLayer();

      expect(result.arrangement).toEqual(new Uint8Array([1]));
      expect(result.layer).toEqual(new Uint8Array([2]));
      const [add, solo] = generate.mock.calls.map(([input]) => input);
      expect(add).toMatchObject({
        audioReference: { bytes: request.wav, mimeType: "audio/wav" },
        includeDurationHint: false,
        forceInstrumental: true,
      });
      expect(add!.prompt).toContain(
        "add one new part: a warm analog bassline. 123 BPM, in the key of the recording.",
      );
      expect(solo).toMatchObject({ previousInteractionId: "arrangement" });
      expect(solo!.audioReference).toBeUndefined();
      expect(solo!.prompt).toContain("solo stem of only the synth bass");
    });

    it.each([
      ["the user's lyrics", { lyrics: "[Verse]\nPaper boats" }, "[Verse]\nPaper boats"],
      ["lyrics of its own", {}, undefined],
    ])("sings %s", async (_, voice, lyrics) => {
      generate
        .mockResolvedValueOnce(reply(1, "arrangement"))
        .mockResolvedValueOnce(reply(2, "solo"));

      await addLayer({ part: "lead vocal", voice });

      const [add, solo] = generate.mock.calls.map(([input]) => input);
      expect(add!.forceInstrumental).toBe(false);
      expect(add!.lyrics).toBe(lyrics);
      expect(add!.prompt).toMatch(/Add no other instruments\.$/);
      expect(solo!.prompt).toContain("exactly as it was sung, same notes, words");
    });

    it("keeps the words, which only the first step returns", async () => {
      const sung = reply(1, "arrangement");
      generate
        .mockResolvedValueOnce({
          ...sung,
          metadata: { ...sung.metadata, lyrics: "[Verse]\nFalling slow" },
        })
        .mockResolvedValueOnce(reply(2, "solo"));

      const result = await addLayer({ part: "lead vocal", voice: {} });
      expect(result.generationSuccess).toMatchObject({
        providerSongId: "solo",
        lyrics: "[Verse]\nFalling slow",
      });
    });

    it("rewords the second request once after a copyright block", async () => {
      generate
        .mockResolvedValueOnce(reply(1, "arrangement"))
        .mockRejectedValueOnce(refusal("recitation"))
        .mockResolvedValueOnce(reply(2));

      expect((await addLayer()).layer).toEqual(new Uint8Array([2]));
      expect(generate.mock.calls[2]![0].prompt).toMatch(/^Remove the drums/);
    });

    it("says nothing was added when the part cannot be separated", async () => {
      generate
        .mockResolvedValueOnce(reply(1, "arrangement"))
        .mockRejectedValueOnce(refusal("safety"));

      await expect(addLayer()).rejects.toThrow(/nothing was added/);
      expect(generate).toHaveBeenCalledTimes(2);
    });

    it("mentions billing when the connection drops on the second request", async () => {
      generate
        .mockResolvedValueOnce(reply(1, "arrangement"))
        .mockRejectedValueOnce(new TypeError("fetch failed"));
      await expect(addLayer()).rejects.toThrow(/may still be billed/);
    });

    it("stops without a second paid request when cancelled", async () => {
      generate.mockRejectedValueOnce(new MusicCancelledError());
      await expect(addLayer()).rejects.toBeInstanceOf(MusicCancelledError);
      expect(generate).toHaveBeenCalledTimes(1);
    });
  });
});

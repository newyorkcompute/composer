import { describe, expect, it, vi } from "vitest";

import { MusicCancelledError, MusicNotConfiguredError } from "./errors";
import {
  buildLyriaPrompt,
  generateLyriaMusic,
  parseLyriaInteraction,
} from "./lyria";

describe("lyria", () => {
  it("asks for the shortest length Lyria writes when a part is shorter", () => {
    expect(
      buildLyriaPrompt({ prompt: "Warm analog pads", musicLengthMs: 16_000 }),
    ).toBe(
      "Warm analog pads\nCreate a 45-second track.\nInstrumental only, no vocals.",
    );
  });

  it("keeps the singing inside a short part", () => {
    const prompt = buildLyriaPrompt({
      prompt: "Soul hook",
      musicLengthMs: 16_500,
      forceInstrumental: false,
      lyrics: "Paper boats",
    });
    expect(prompt).toContain("Sing everything in the first 14 seconds. End the last word there");
    expect(prompt.endsWith("Lyrics:\nPaper boats")).toBe(true);
  });

  it("puts the words to sing after every instruction", () => {
    expect(
      buildLyriaPrompt({
        prompt: "Indie folk",
        musicLengthMs: 180_000,
        forceInstrumental: false,
        lyrics: "[Verse 1]\nPaper boats (paper boats)",
      }),
    ).toBe(
      "Indie folk\nCreate a 180-second track.\n\nLyrics:\n[Verse 1]\nPaper boats (paper boats)",
    );
  });

  it("keeps the requested words, apart from the prompt, when Lyria returns none", async () => {
    const lyrics = "la ".repeat(1_300).trim();
    const fetchImpl = vi.fn().mockResolvedValue(
      Response.json({
        id: "song",
        output_audio: { data: Buffer.from("abc").toString("base64") },
      }),
    );
    const { metadata } = await generateLyriaMusic(
      {
        requestId: "00000000-0000-4000-8000-000000000004",
        prompt: "Indie folk",
        musicLengthMs: 180_000,
        lyrics,
        generationMode: "prompt",
      },
      { apiKey: "key", fetch: fetchImpl },
    );

    expect(JSON.parse(fetchImpl.mock.calls[0]![1].body).input).toContain(lyrics);
    expect(metadata.providerPrompt).not.toContain("Instrumental only");
    expect(metadata.lyrics).toBe(lyrics);
    expect(metadata.providerPrompt).not.toContain("la la");
  });

  it("parses audio from interaction steps", () => {
    const audio = Buffer.from("abc").toString("base64");
    const parsed = parseLyriaInteraction({
      id: "interaction-1",
      steps: [
        {
          type: "model_output",
          content: [
            { type: "text", text: "# Rain\n\n## Verse\n\nFalling slow" },
            { type: "audio", data: audio, mime_type: "audio/mpeg" },
          ],
        },
      ],
    });
    expect(parsed.interactionId).toBe("interaction-1");
    expect(Buffer.from(parsed.audio).toString()).toBe("abc");
    expect(parsed.lyrics).toBe("[Verse]\nFalling slow");
  });

  it("posts to the v1beta interactions endpoint", async () => {
    const audio = Buffer.from("xyz").toString("base64");
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        id: "interaction-2",
        output_audio: { data: audio, mime_type: "audio/mpeg" },
      }),
    });

    const result = await generateLyriaMusic(
      {
        requestId: "00000000-0000-4000-8000-000000000001",
        prompt: "Night drive",
        musicLengthMs: 30_000,
        generationMode: "prompt",
      },
      { apiKey: "gem-test", fetch: fetchImpl as unknown as typeof fetch },
    );

    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/v1beta/interactions");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe(
      "gem-test",
    );
    expect(JSON.parse(String(init.body)).model).toBe("lyria-4");
    expect(result.metadata.provider).toBe("lyria");
    expect(result.metadata.providerSongId).toBe("interaction-2");
  });

  it("uses lyria-4 and previous_interaction_id for chained edits", async () => {
    const audio = Buffer.from("edit").toString("base64");
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        id: "interaction-3",
        output_audio: { data: audio, mime_type: "audio/mpeg" },
      }),
    });

    const result = await generateLyriaMusic(
      {
        requestId: "00000000-0000-4000-8000-000000000002",
        prompt: "Replace the chorus",
        includeDurationHint: false,
        musicLengthMs: 12_000,
        forceInstrumental: false,
        previousInteractionId: "interaction-2",
        generationMode: "inpaint",
      },
      { apiKey: "gem-test", fetch: fetchImpl as unknown as typeof fetch },
    );

    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(body.model).toBe("lyria-4");
    expect(body.previous_interaction_id).toBe("interaction-2");
    expect(body.input).not.toContain("Create a 12-second track.");
    expect(result.metadata.sourceProviderSongId).toBe("interaction-2");
  });

  it("requests WAV from lyria-4, also for a short part", async () => {
    const wav = Buffer.from("RIFF0000WAVEfmt ").toString("base64");
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ output_audio: { data: wav } }),
    });
    const generate = (musicLengthMs: number) =>
      generateLyriaMusic(
        {
          requestId: "00000000-0000-4000-8000-000000000003",
          prompt: "Night drive",
          musicLengthMs,
          generationMode: "prompt",
        },
        { apiKey: "gem-test", fetch: fetchImpl as unknown as typeof fetch },
      );

    const song = await generate(180_000);
    await generate(20_000);

    const bodies = fetchImpl.mock.calls.map(([, init]) =>
      JSON.parse(String(init.body)),
    );
    const wavFromLyria4 = {
      model: "lyria-4",
      response_format: { type: "audio", mime_type: "audio/wav" },
    };
    expect(bodies).toMatchObject([wavFromLyria4, wavFromLyria4]);
    expect(song.metadata.lyriaOutputFormat).toBe("audio/wav");
  });

  it("asks nothing of Google without a key, or once it is cancelled", async () => {
    const fetchImpl = vi.fn();
    const input = {
      requestId: "00000000-0000-4000-8000-000000000005",
      prompt: "Night drive",
      musicLengthMs: 60_000,
      generationMode: "prompt" as const,
    };
    await expect(generateLyriaMusic(input, { fetch: fetchImpl })).rejects.toBeInstanceOf(
      MusicNotConfiguredError,
    );
    await expect(
      generateLyriaMusic(input, { apiKey: "key", fetch: fetchImpl, signal: AbortSignal.abort() }),
    ).rejects.toBeInstanceOf(MusicCancelledError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("stops a running request when it is cancelled", async () => {
    const controller = new AbortController();
    const fetchImpl = vi.fn(
      (_url: unknown, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    );
    const running = generateLyriaMusic(
      {
        requestId: "00000000-0000-4000-8000-000000000006",
        prompt: "Night drive",
        musicLengthMs: 60_000,
        generationMode: "prompt",
      },
      { apiKey: "key", fetch: fetchImpl as typeof fetch, signal: controller.signal },
    );
    controller.abort();
    await expect(running).rejects.toBeInstanceOf(MusicCancelledError);
  });

  describe("failed requests", () => {
    const fail = (
      status: number,
      error: unknown,
      input: Partial<Parameters<typeof generateLyriaMusic>[0]> = {},
    ) =>
      generateLyriaMusic(
        {
          requestId: "00000000-0000-4000-8000-000000000004",
          prompt: "Night drive",
          musicLengthMs: 60_000,
          generationMode: "prompt",
          ...input,
        },
        {
          apiKey: "gem-test",
          fetch: vi.fn(async () =>
            Response.json(
              Array.isArray(error) ? { errors: error } : { error },
              { status },
            ),
          ) as unknown as typeof fetch,
        },
      ).catch((error: unknown) => error);

    const audioReference = {
      bytes: new Uint8Array([1]),
      mimeType: "audio/wav" as const,
    };

    it("explains vocals in an upload, the copyright filter and safety blocks", async () => {
      const prohibited = { code: "prohibited_content", message: "Blocked." };
      expect(await fail(400, prohibited, { audioReference })).toMatchObject({
        message: expect.stringContaining("vocals or speech"),
      });
      expect(await fail(400, prohibited)).toMatchObject({
        message: expect.not.stringContaining("uploaded audio"),
      });
      expect(await fail(400, { code: "recitation" })).toMatchObject({
        message: expect.stringContaining("copyright filter"),
      });
      expect(await fail(400, { code: "blocklist" })).toMatchObject({
        message: expect.stringContaining("safety filter"),
      });
    });

    it("keeps Google's own message for anything else", async () => {
      expect(
        await fail(429, { code: 429, message: "Quota exceeded." }),
      ).toMatchObject({ message: "Quota exceeded.", mayBeExpiredSession: false });
    });

    it("only suspects an expired session on an unexplained chained failure", async () => {
      const chained = { previousInteractionId: "old-song" };
      const invalid = { code: 400, message: "Invalid argument." };
      expect(await fail(404, { code: 404 }, chained)).toMatchObject({
        mayBeExpiredSession: true,
      });
      expect(await fail(400, invalid, chained)).toMatchObject({
        mayBeExpiredSession: true,
      });
      expect(await fail(400, invalid)).toMatchObject({
        mayBeExpiredSession: false,
      });
      expect(
        await fail(400, { code: "recitation" }, chained),
      ).toMatchObject({ mayBeExpiredSession: false });
      expect(
        await fail(404, { code: "not_found" }, chained),
      ).toMatchObject({ mayBeExpiredSession: true });
      expect(
        await fail(
          403,
          {
            code: "permission_denied",
            message: "You do not have permission to access the content.",
          },
          chained,
        ),
      ).toMatchObject({ mayBeExpiredSession: true });
      expect(
        await fail(400, { code: "jailbreak", message: "Blocked." }, chained),
      ).toMatchObject({ message: "Blocked.", mayBeExpiredSession: false });
      expect(
        await fail(400, [{ code: "recitation" }], chained),
      ).toMatchObject({
        message: expect.stringContaining("copyright filter"),
        mayBeExpiredSession: false,
      });
      expect(
        await fail(400, { message: "API key not valid." }, chained),
      ).toMatchObject({ mayBeExpiredSession: false });
    });
  });
});

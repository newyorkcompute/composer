import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_IMPORT_FILE_BYTES } from "@composer/desktop/shared/import-limits";
import { MusicCancelledError } from "@composer/desktop/shared/music-errors";
import {
  collectMusicStream,
  draftCompositionPlan,
  generateMusic,
  MusicGenerationError,
  MusicNotConfiguredError,
  normalizeMusicProviderError,
} from "./music-service";

const REQUEST_ID = "00000000-0000-4000-8000-000000000001";

function streamFromChunks(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  let index = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index >= chunks.length) {
        controller.close();
        return;
      }
      controller.enqueue(chunks[index]);
      index += 1;
    },
  });
}

function musicResponse(
  chunks: Uint8Array[],
  status = 200,
): Response {
  return new Response(streamFromChunks(chunks), { status });
}

function musicErrorResponse(status: number, body?: unknown): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers:
      body === undefined ? undefined : { "Content-Type": "application/json" },
  });
}

describe("collectMusicStream", () => {
  it("concatenates stream chunks into one Uint8Array", async () => {
    const data = await collectMusicStream(
      streamFromChunks([
        Uint8Array.from([1, 2]),
        Uint8Array.from([3, 4, 5]),
      ]),
    );

    expect(data).toEqual(Uint8Array.from([1, 2, 3, 4, 5]));
  });

  it("rejects empty streams", async () => {
    await expect(collectMusicStream(streamFromChunks([]))).rejects.toThrow(
      /empty or invalid/i,
    );
  });

  it("rejects oversized streams using the import limit", async () => {
    const oversizedChunk = new Uint8Array(MAX_IMPORT_FILE_BYTES + 1);
    await expect(collectMusicStream(streamFromChunks([oversizedChunk]))).rejects.toThrow(
      /per-file import limit/i,
    );
  });

  it("throws MusicCancelledError when aborted after stream completion before merge", async () => {
    const controller = new AbortController();
    const stream = new ReadableStream<Uint8Array>({
      start(streamController) {
        streamController.enqueue(Uint8Array.from([1, 2, 3]));
        streamController.close();
      },
    });

    const promise = collectMusicStream(
      stream,
      MAX_IMPORT_FILE_BYTES,
      controller.signal,
    );
    queueMicrotask(() => controller.abort());
    await expect(promise).rejects.toBeInstanceOf(MusicCancelledError);
  });
});

describe("generateMusic", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("throws when the API key is missing", async () => {
    await expect(
      generateMusic(
        {
          prompt: "Ambient pads",
          musicLengthMs: 5000,
          projectGeneration: 0,
        requestId: REQUEST_ID,
        },
        { env: { ELEVENLABS_API_KEY: "   " } },
      ),
    ).rejects.toBeInstanceOf(MusicNotConfiguredError);
  });

  it("calls ElevenLabs with music_v2 options", async () => {
    const fetchMusic = vi.fn().mockResolvedValue(
      musicResponse([Uint8Array.from([9, 8, 7])]),
    );

    const data = await generateMusic(
      {
        prompt: "  Warm lo-fi beat  ",
        musicLengthMs: 10000,
        projectGeneration: 3,
      requestId: REQUEST_ID,
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic,
      },
    );

    expect(fetchMusic).toHaveBeenCalledOnce();
    const [url, options] = fetchMusic.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      "https://api.elevenlabs.io/v1/music?output_format=mp3_48000_192",
    );
    expect(options).toMatchObject({
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "xi-api-key": "test-key",
      },
    });
    const requestBody = JSON.parse(String(options.body)) as Record<string, unknown>;
    expect(requestBody).toEqual({
      prompt: "Warm lo-fi beat",
      music_length_ms: 10000,
      model_id: "music_v2",
      force_instrumental: true,
    });
    expect(requestBody).not.toHaveProperty("composition_plan");
    expect(data).toEqual(Uint8Array.from([9, 8, 7]));
  });

  it("sends force_instrumental false when forceInstrumental is false", async () => {
    const fetchMusic = vi.fn().mockResolvedValue(
      musicResponse([Uint8Array.from([1])]),
    );

    await generateMusic(
      {
        prompt: "Vocal hook",
        musicLengthMs: 5000,
        projectGeneration: 0,
        requestId: REQUEST_ID,
        forceInstrumental: false,
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic,
      },
    );

    const [, options] = fetchMusic.mock.calls[0] as [string, RequestInit];
    const requestBody = JSON.parse(String(options.body)) as Record<string, unknown>;
    expect(requestBody).toMatchObject({
      force_instrumental: false,
    });
    expect(requestBody).not.toHaveProperty("composition_plan");
  });

  it("returns a prompt suggestion for 422 responses", async () => {
    const fetchMusic = vi.fn().mockResolvedValue(
      musicErrorResponse(422, {
        detail: {
          prompt_suggestion:
            "Try an original instrumental track with warm analog synths.",
        },
      }),
    );

    await expect(
      generateMusic(
        {
          prompt: "A song like The Beatles",
          musicLengthMs: 8000,
          projectGeneration: 1,
        requestId: REQUEST_ID,
        },
        {
          env: { ELEVENLABS_API_KEY: "test-key" },
          fetch: fetchMusic,
        },
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message:
        "ElevenLabs rejected the music generation request. Try an original instrumental track with warm analog synths.",
    });
  });

  it("returns a prompt suggestion from a top-level provider field", async () => {
    const fetchMusic = vi.fn().mockResolvedValue(
      musicErrorResponse(422, {
        prompt_suggestion: "Describe an upbeat funk groove without artist names.",
      }),
    );

    await expect(
      generateMusic(
        {
          prompt: "Copy a famous funk band",
          musicLengthMs: 8000,
          projectGeneration: 1,
        requestId: REQUEST_ID,
        },
        {
          env: { ELEVENLABS_API_KEY: "test-key" },
          fetch: fetchMusic,
        },
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message:
        "ElevenLabs rejected the music generation request. Describe an upbeat funk groove without artist names.",
    });
  });

  it("keeps generic 422 handling when no prompt suggestion is present", async () => {
    const fetchMusic = vi.fn().mockResolvedValue(
      musicErrorResponse(422, { detail: { status: "bad_prompt" } }),
    );

    await expect(
      generateMusic(
        {
          prompt: "Invalid prompt",
          musicLengthMs: 8000,
          projectGeneration: 1,
        requestId: REQUEST_ID,
        },
        {
          env: { ELEVENLABS_API_KEY: "test-key" },
          fetch: fetchMusic,
        },
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: "ElevenLabs rejected the music generation request.",
    });
  });

  it("normalizes provider failures from compose", async () => {
    const fetchMusic = vi.fn().mockResolvedValue(musicResponse([], 429));

    await expect(
      generateMusic(
        {
          prompt: "Driving techno",
          musicLengthMs: 8000,
          projectGeneration: 1,
        requestId: REQUEST_ID,
        },
        {
          env: { ELEVENLABS_API_KEY: "test-key" },
          fetch: fetchMusic,
        },
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: "ElevenLabs rate limit exceeded. Try again later.",
    });
  });

  it("sends composition_plan without music_length_ms for plan-based requests", async () => {
    const fetchMusic = vi.fn().mockResolvedValue(
      musicResponse([Uint8Array.from([4, 5, 6])]),
    );

    const data = await generateMusic(
      {
        compositionPlan: {
          chunks: [
            {
              text: "Intro groove",
              durationMs: 5000,
              positiveStyles: ["funk"],
              negativeStyles: ["distorted"],
              contextAdherence: "medium",
            },
            {
              text: "Outro fade",
              durationMs: 7000,
              positiveStyles: ["smooth"],
              negativeStyles: [],
            },
          ],
        },
        projectGeneration: 2,
        requestId: REQUEST_ID,
        forceInstrumental: false,
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic,
      },
    );

    expect(fetchMusic).toHaveBeenCalledOnce();
    const [, options] = fetchMusic.mock.calls[0] as [string, RequestInit];
    const requestBody = JSON.parse(String(options.body)) as Record<string, unknown>;
    expect(requestBody).toEqual({
      composition_plan: {
        chunks: [
          {
            text: "Intro groove",
            duration_ms: 5000,
            positive_styles: ["funk"],
            negative_styles: ["distorted"],
            context_adherence: "medium",
          },
          {
            text: "Outro fade",
            duration_ms: 7000,
            positive_styles: ["smooth"],
            negative_styles: [],
          },
        ],
      },
      model_id: "music_v2",
    });
    expect(requestBody).not.toHaveProperty("force_instrumental");
    expect(requestBody).not.toHaveProperty("prompt");
    expect(requestBody).not.toHaveProperty("music_length_ms");
    expect(data).toEqual(Uint8Array.from([4, 5, 6]));
  });

  it("throws MusicCancelledError when the external signal aborts before fetch resolves", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchMusic = vi.fn();

    await expect(
      generateMusic(
        {
          prompt: "Warm pads",
          musicLengthMs: 5000,
          projectGeneration: 0,
          requestId: REQUEST_ID,
        },
        {
          env: { ELEVENLABS_API_KEY: "test-key" },
          fetch: fetchMusic,
          signal: controller.signal,
        },
      ),
    ).rejects.toBeInstanceOf(MusicCancelledError);
    expect(fetchMusic).not.toHaveBeenCalled();
  });

  it("throws MusicCancelledError when the external signal aborts during body read", async () => {
    const controller = new AbortController();
    const fetchMusic = vi.fn().mockResolvedValue(
      musicResponse([Uint8Array.from([1, 2, 3])]),
    );

    const promise = generateMusic(
      {
        prompt: "Warm pads",
        musicLengthMs: 5000,
        projectGeneration: 0,
        requestId: REQUEST_ID,
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic,
        signal: controller.signal,
      },
    );

    controller.abort();
    await expect(promise).rejects.toBeInstanceOf(MusicCancelledError);
  });

  it("throws MusicCancelledError when aborted after stream completion before returning bytes", async () => {
    const controller = new AbortController();
    const fetchMusic = vi.fn().mockResolvedValue(
      musicResponse([Uint8Array.from([1, 2, 3])]),
    );

    const promise = generateMusic(
      {
        prompt: "Warm pads",
        musicLengthMs: 5000,
        projectGeneration: 0,
        requestId: REQUEST_ID,
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic,
        signal: controller.signal,
      },
    );

    queueMicrotask(() => controller.abort());
    await expect(promise).rejects.toBeInstanceOf(MusicCancelledError);
  });
});

describe("draftCompositionPlan", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("maps snake_case plan chunks into the schema shape", async () => {
    const fetchMusic = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          chunks: [
            {
              text: "Intro with soft pads",
              duration_ms: 5000,
              positive_styles: ["ambient", "warm"],
              negative_styles: ["harsh"],
              context_adherence: "high",
            },
            {
              text: "Build with percussion",
              duration_ms: 8000,
              positive_styles: ["driving"],
            },
          ],
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      ),
    );

    const plan = await draftCompositionPlan(
      {
        prompt: "Ambient electronic track",
        musicLengthMs: 13000,
        projectGeneration: 0,
      requestId: REQUEST_ID,
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic,
      },
    );

    expect(fetchMusic).toHaveBeenCalledOnce();
    const [url, options] = fetchMusic.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.elevenlabs.io/v1/music/plan");
    expect(options).toMatchObject({
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "xi-api-key": "test-key",
      },
    });
    expect(JSON.parse(String(options.body))).toEqual({
      prompt: "Ambient electronic track",
      music_length_ms: 13000,
      model_id: "music_v2",
    });
    expect(plan).toEqual({
      chunks: [
        {
          text: "Intro with soft pads",
          durationMs: 5000,
          positiveStyles: ["ambient", "warm"],
          negativeStyles: ["harsh"],
          contextAdherence: "high",
        },
        {
          text: "Build with percussion",
          durationMs: 8000,
          positiveStyles: ["driving"],
          negativeStyles: [],
        },
      ],
    });
  });

  it("throws when the API key is missing", async () => {
    await expect(
      draftCompositionPlan(
        {
          prompt: "Ambient pads",
          musicLengthMs: 5000,
          projectGeneration: 0,
        requestId: REQUEST_ID,
        },
        { env: { ELEVENLABS_API_KEY: "   " } },
      ),
    ).rejects.toBeInstanceOf(MusicNotConfiguredError);
  });

  it("throws when the provider returns an invalid plan shape", async () => {
    const fetchMusic = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ chunks: [{ text: "Missing duration" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(
      draftCompositionPlan(
        {
          prompt: "Ambient pads",
          musicLengthMs: 5000,
          projectGeneration: 0,
        requestId: REQUEST_ID,
        },
        {
          env: { ELEVENLABS_API_KEY: "test-key" },
          fetch: fetchMusic,
        },
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: "ElevenLabs returned an invalid composition plan.",
    });
  });

  it("throws MusicCancelledError when the external signal aborts before plan fetch resolves", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchMusic = vi.fn();

    await expect(
      draftCompositionPlan(
        {
          prompt: "Ambient pads",
          musicLengthMs: 5000,
          projectGeneration: 0,
          requestId: REQUEST_ID,
        },
        {
          env: { ELEVENLABS_API_KEY: "test-key" },
          fetch: fetchMusic,
          signal: controller.signal,
        },
      ),
    ).rejects.toBeInstanceOf(MusicCancelledError);
    expect(fetchMusic).not.toHaveBeenCalled();
  });
});

describe("normalizeMusicProviderError", () => {
  it("maps provider failures without exposing the API key", () => {
    const apiKey = "super-secret-key";
    const error = new Error(`Request failed for key ${apiKey}`);

    const normalized = normalizeMusicProviderError(error, apiKey);

    expect(normalized).toBeInstanceOf(MusicGenerationError);
    expect(normalized.message).toBe("ElevenLabs music generation failed.");
    expect(normalized.message).not.toContain(apiKey);
  });

  it("maps unknown failures to a stable message", () => {
    expect(normalizeMusicProviderError(new Error("socket closed"), "test-key").message).toBe(
      "ElevenLabs music generation failed.",
    );
  });
});

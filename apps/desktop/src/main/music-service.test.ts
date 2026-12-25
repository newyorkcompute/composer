import { afterEach, describe, expect, it, vi } from "vitest";
import { assertImportFileSize, MAX_IMPORT_FILE_BYTES } from "@composer/desktop/shared/import-limits";
import {
  MusicCancelledError,
  MusicGenerationError,
  MusicNotConfiguredError,
} from "@composer/ai-music/errors";
import type { MusicGenerationRequest } from "@composer/desktop/shared/music-generation-schema";
import { createGenerationCompositionPlan } from "@composer/song/composition-plan";
import {
  calculateComposeTimeoutMs,
  MAX_COMPOSE_TIMEOUT_MS,
} from "@composer/desktop/shared/music-timeout-policy";
import {
  collectMusicStream,
  draftCompositionPlan,
  generateMusic,
  generateMusicDetailed,
  composeMusicWithDetailedStream,
  generateMusicWithDetailedStream,
  generateMusicWithReference,
  extendMusic,
  inpaintMusic,
  normalizeMusicProviderError,
} from "./music-service";
import {
  encodeSseFrame,
} from "./music-detailed-stream-parser";
import { createMusicUploadCache } from "./music-upload-cache";
import { AssetPathError } from "./project-asset-write";
import { StaleImportError } from "./project-service";
import { STALE_PROJECT_GENERATION_MESSAGE } from "./music-local-errors";

vi.mock("electron", () => ({}));

const REQUEST_ID = "00000000-0000-4000-8000-000000000001";
const DETAILED_STREAM_URL =
  "https://api.elevenlabs.io/v1/music/detailed/stream?output_format=mp3_48000_192";

function detailedMusicStreamResponse(
  audio: Uint8Array,
  extras: Array<{ event?: string; data: unknown }> = [],
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  const frames = [
    ...extras.map((entry) =>
      encodeSseFrame({
        event: entry.event,
        data:
          typeof entry.data === "string"
            ? entry.data
            : JSON.stringify(entry.data),
      }),
    ),
    encodeSseFrame({
      event: "audio_chunk",
      data: JSON.stringify({
        audio_base64: Buffer.from(audio).toString("base64"),
      }),
    }),
    encodeSseFrame({ event: "done", data: "[DONE]" }),
  ].join("");
  return new Response(streamFromChunks([new TextEncoder().encode(frames)]), {
    status,
    headers: extraHeaders,
  });
}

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

function musicErrorResponse(
  status: number,
  body?: unknown,
  extraHeaders?: Record<string, string>,
): Response {
  const headers: Record<string, string> = {
    ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    ...extraHeaders,
  };
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: Object.keys(headers).length > 0 ? headers : undefined,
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

  it("uses a custom final-size validator instead of the import limit", async () => {
    const allowBytes = 100;
    const payload = new Uint8Array([1, 2, 3, 4]);
    const data = await collectMusicStream(streamFromChunks([payload]), allowBytes, {
      assertFinalSize: (byteLength) => {
        if (byteLength > allowBytes) {
          throw new Error("custom final-size limit exceeded");
        }
      },
    });
    expect(data.byteLength).toBe(4);

    await expect(
      collectMusicStream(streamFromChunks([payload]), allowBytes, {
        assertFinalSize: (byteLength) => {
          if (byteLength > 2) {
            throw new Error("custom final-size limit exceeded");
          }
        },
      }),
    ).rejects.toThrow(/custom final-size limit exceeded/i);
  });

  it("allows stem ZIP sizes above the import limit via assertStemZipCompressedSize", async () => {
    const { assertStemZipCompressedSize } = await import("./music-stem-zip");
    expect(() =>
      assertStemZipCompressedSize(MAX_IMPORT_FILE_BYTES + 1),
    ).not.toThrow();
    expect(() => assertImportFileSize(MAX_IMPORT_FILE_BYTES + 1)).toThrow(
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
      { externalSignal: controller.signal },
    );
    queueMicrotask(() => controller.abort());
    await expect(promise).rejects.toBeInstanceOf(MusicCancelledError);
  });

  it("times out body streaming separately from user cancellation", async () => {
    const controller = new AbortController();
    const timeoutController = new AbortController();
    const stream = new ReadableStream<Uint8Array>({
      pull() {
        return new Promise(() => {});
      },
    });

    const promise = collectMusicStream(stream, MAX_IMPORT_FILE_BYTES, {
      signal: timeoutController.signal,
      externalSignal: controller.signal,
    });

    queueMicrotask(() => timeoutController.abort());
    await expect(promise).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: "ElevenLabs music generation timed out.",
    });
  });

  it("reports generic provider failures for non-abort stream read errors", async () => {
    const stream = new ReadableStream<Uint8Array>({
      pull() {
        throw new Error("stream corrupted");
      },
    });

    await expect(collectMusicStream(stream)).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: "ElevenLabs music generation failed.",
    });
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

  it("calls ElevenLabs with music_v2_5 options on the raw compose path", async () => {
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
        fetch: fetchMusic as typeof fetch,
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
      model_id: "music_v2_5",
      force_instrumental: true,
    });
    expect(requestBody).not.toHaveProperty("composition_plan");
    expect(requestBody).not.toHaveProperty("with_timestamps");
    expect(data).toEqual(Uint8Array.from([9, 8, 7]));
  });

  it("returns bounded provider metadata and client request id from generateMusicDetailed", async () => {
    const fetchMusic = vi.fn().mockResolvedValue(
      new Response(streamFromChunks([Uint8Array.from([9, 8, 7])]), {
        status: 200,
        headers: {
          "request-id": "req-123",
          "x-trace-id": "trace-456",
          "song-id": "song-789",
          authorization: "Bearer secret",
        },
      }),
    );

    const result = await generateMusicDetailed(
      {
        prompt: "Warm lo-fi beat",
        musicLengthMs: 10000,
        projectGeneration: 3,
        requestId: REQUEST_ID,
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic as typeof fetch,
      },
    );

    expect(result.audio).toEqual(Uint8Array.from([9, 8, 7]));
    expect(result.metadata).toEqual({
      clientRequestId: REQUEST_ID,
      generationMode: "prompt",
      providerPrompt: "Warm lo-fi beat",
      providerRequestId: "req-123",
      providerTraceId: "trace-456",
      providerSongId: "song-789",
    });
  });

  it("stores the exact submitted composition plan for plan-based generation", async () => {
    const plan = createGenerationCompositionPlan([
      {
        text: "[Intro] Warm pad",
        durationMs: 5000,
        positiveStyles: ["ambient"],
        negativeStyles: ["harsh"],
      },
    ]);
    const fetchMusic = vi.fn().mockResolvedValue(
      musicResponse([Uint8Array.from([1])]),
    );

    const result = await generateMusicDetailed(
      {
        compositionPlan: plan,
        projectGeneration: 0,
        requestId: REQUEST_ID,
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic as typeof fetch,
      },
    );

    expect(result.metadata).toMatchObject({
      clientRequestId: REQUEST_ID,
      generationMode: "compositionPlan",
      submittedCompositionPlan: plan,
    });
    expect(result.metadata).not.toHaveProperty("providerPrompt");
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
        fetch: fetchMusic as typeof fetch,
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
          fetch: fetchMusic as typeof fetch,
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
          fetch: fetchMusic as typeof fetch,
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
          fetch: fetchMusic as typeof fetch,
        },
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: "ElevenLabs rejected the music generation request.",
    });
  });

  it("retries compose only for 429 responses and surfaces Retry-After", async () => {
    const fetchMusic = vi
      .fn()
      .mockResolvedValueOnce(
        musicErrorResponse(429, { detail: { status: "rate_limited" } }),
      )
      .mockResolvedValueOnce(
        new Response(null, {
          status: 429,
          headers: { "retry-after": "2" },
        }),
      )
      .mockResolvedValue(musicResponse([Uint8Array.from([1])]));

    const sleep = vi.fn().mockResolvedValue(undefined);
    const data = await generateMusic(
      {
        prompt: "Driving techno",
        musicLengthMs: 8000,
        projectGeneration: 1,
        requestId: REQUEST_ID,
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic as typeof fetch,
        sleep,
        retryDelayDeps: { random: () => 0 },
      },
    );

    expect(fetchMusic).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
    expect(data).toEqual(Uint8Array.from([1]));
  });

  it("extracts provider IDs only from the final successful compose response after retry", async () => {
    const fetchMusic = vi
      .fn()
      .mockResolvedValueOnce(
        musicErrorResponse(
          429,
          { detail: { status: "rate_limited" } },
          { "request-id": "req-failed", "x-trace-id": "trace-failed" },
        ),
      )
      .mockResolvedValueOnce(
        new Response(streamFromChunks([Uint8Array.from([1])]), {
          status: 200,
          headers: {
            "request-id": "req-success",
            "x-trace-id": "trace-success",
            "song-id": "song-success",
          },
        }),
      );

    const sleep = vi.fn().mockResolvedValue(undefined);
    const result = await generateMusicDetailed(
      {
        prompt: "Driving techno",
        musicLengthMs: 8000,
        projectGeneration: 1,
        requestId: REQUEST_ID,
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic as typeof fetch,
        sleep,
        retryDelayDeps: { random: () => 0 },
      },
    );

    expect(fetchMusic).toHaveBeenCalledTimes(2);
    expect(result.metadata).toMatchObject({
      clientRequestId: REQUEST_ID,
      generationMode: "prompt",
      providerRequestId: "req-success",
      providerTraceId: "trace-success",
      providerSongId: "song-success",
    });
    expect(result.metadata.providerRequestId).not.toBe("req-failed");
    expect(result.metadata.providerTraceId).not.toBe("trace-failed");
  });

  it("does not retry paid compose on 503 or network failures", async () => {
    const fetchMusic = vi.fn().mockResolvedValue(musicErrorResponse(503));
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
          fetch: fetchMusic as typeof fetch,
        },
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: "ElevenLabs music generation failed.",
    });
    expect(fetchMusic).toHaveBeenCalledOnce();

    const networkFetch = vi
      .fn()
      .mockRejectedValue(new TypeError("fetch failed"));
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
          fetch: networkFetch,
        },
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: "ElevenLabs music generation failed.",
    });
    expect(networkFetch).toHaveBeenCalledOnce();
  });

  it("exhausts compose retries for repeated 429 responses", async () => {
    const fetchMusic = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ detail: { status: "rate_limited" } }), {
        status: 429,
        headers: {
          "Content-Type": "application/json",
          "retry-after": "1",
          "request-id": "req-429",
        },
      }),
    );
    const sleep = vi.fn().mockResolvedValue(undefined);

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
          fetch: fetchMusic as typeof fetch,
          sleep,
          retryDelayDeps: { random: () => 0 },
        },
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message:
        "ElevenLabs rate limit exceeded. Try again in 1 second. (Request ID: req-429)",
      requestId: "req-429",
    });
    expect(fetchMusic).toHaveBeenCalledTimes(4);
    expect(sleep).toHaveBeenCalledTimes(3);
  });

  it("uses duration-aware compose timeouts for long plans", () => {
    const tenMinutePlanMs = 600_000;
    expect(calculateComposeTimeoutMs(tenMinutePlanMs)).toBe(MAX_COMPOSE_TIMEOUT_MS);
  });

  it("returns composition plan suggestions for bad composition plans", async () => {
    const fetchMusic = vi.fn().mockResolvedValue(
      musicErrorResponse(422, {
        detail: {
          prompt_suggestion: "Use original styles only.",
          composition_plan_suggestion: {
            chunks: [
              {
                text: "Safer intro",
                duration_ms: 5000,
                positive_styles: ["ambient"],
                negative_styles: ["harsh"],
              },
            ],
          },
          request_id: "req-plan",
        },
      }),
    );

    await expect(
      generateMusic(
        {
          prompt: "Beatles-style intro",
          musicLengthMs: 8000,
          projectGeneration: 1,
          requestId: REQUEST_ID,
        },
        {
          env: { ELEVENLABS_API_KEY: "test-key" },
          fetch: fetchMusic as typeof fetch,
        },
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message:
        "ElevenLabs rejected the composition plan. Use original styles only. (Request ID: req-plan)",
      compositionPlanSuggestion: {
        chunks: [
          {
            text: "Safer intro",
            durationMs: 5000,
            positiveStyles: ["ambient"],
            negativeStyles: ["harsh"],
          },
        ],
      },
      requestId: "req-plan",
    });
  });

  it("aborts compose retry backoff promptly on cancellation", async () => {
    const controller = new AbortController();
    const fetchMusic = vi.fn().mockResolvedValue(
      musicErrorResponse(429, { detail: { status: "rate_limited" } }),
    );
    const sleep = vi.fn(async (_ms, signal) => {
      controller.abort();
      if (signal?.aborted) {
        throw new MusicCancelledError();
      }
    });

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
          fetch: fetchMusic as typeof fetch,
          signal: controller.signal,
          sleep,
          retryDelayDeps: { random: () => 0 },
        },
      ),
    ).rejects.toBeInstanceOf(MusicCancelledError);
  });

  it("times out when Retry-After backoff exceeds the remaining deadline", async () => {
    let nowMs = 0;
    const fetchMusic = vi.fn().mockImplementation(async () => {
      nowMs = 89_500;
      return musicErrorResponse(
        429,
        { detail: { status: "rate_limited" } },
        { "retry-after": "120" },
      );
    });
    const sleep = vi.fn(async (ms) => {
      nowMs += ms;
    });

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
          fetch: fetchMusic as typeof fetch,
          now: () => nowMs,
          sleep,
          retryDelayDeps: { random: () => 0 },
        },
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: "ElevenLabs music generation timed out.",
    });
    expect(sleep).toHaveBeenCalledWith(500, undefined);
  });

  it("prefers cancellation over provider errors after response parsing", async () => {
    const controller = new AbortController();
    const fetchMusic = vi.fn().mockImplementation(async () => {
      controller.abort();
      return musicErrorResponse(422, {
        detail: { prompt_suggestion: "Try again without artist names." },
      });
    });

    await expect(
      generateMusic(
        {
          prompt: "Beatles-style beat",
          musicLengthMs: 8000,
          projectGeneration: 1,
          requestId: REQUEST_ID,
        },
        {
          env: { ELEVENLABS_API_KEY: "test-key" },
          fetch: fetchMusic as typeof fetch,
          signal: controller.signal,
        },
      ),
    ).rejects.toBeInstanceOf(MusicCancelledError);
  });

  it("times out when a non-retryable error body stalls until the deadline", async () => {
    vi.useFakeTimers();
    try {
      const fetchMusic = vi.fn().mockResolvedValue(
        new Response(
          new ReadableStream({
            pull() {
              return new Promise(() => {});
            },
          }),
          {
            status: 422,
            headers: { "Content-Type": "application/json" },
          },
        ),
      );

      const promise = generateMusic(
        {
          prompt: "Beatles-style beat",
          musicLengthMs: 8000,
          projectGeneration: 1,
          requestId: REQUEST_ID,
        },
        {
          env: { ELEVENLABS_API_KEY: "test-key" },
          fetch: fetchMusic as typeof fetch,
        },
      );
      const assertion = expect(promise).rejects.toMatchObject({
        name: "MusicGenerationError",
        message: "ElevenLabs music generation timed out.",
      });

      await vi.advanceTimersByTimeAsync(90_000);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });

  it("cancels stalled non-retryable error body parsing with MusicCancelledError", async () => {
    const controller = new AbortController();
    const fetchMusic = vi.fn().mockResolvedValue({
      ok: false,
      status: 422,
      headers: new Headers({ "Content-Type": "application/json" }),
      json: () => new Promise(() => {}),
      body: {
        cancel: vi.fn().mockResolvedValue(undefined),
      },
    } as unknown as Response);

    const promise = generateMusic(
      {
        prompt: "Beatles-style beat",
        musicLengthMs: 8000,
        projectGeneration: 1,
        requestId: REQUEST_ID,
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic as typeof fetch,
        signal: controller.signal,
      },
    );
    const assertion = expect(promise).rejects.toBeInstanceOf(MusicCancelledError);

    queueMicrotask(() => controller.abort());
    await assertion;
  });

  it("reports unusable composition plan suggestions without dumping raw data", async () => {
    const fetchMusic = vi.fn().mockResolvedValue(
      musicErrorResponse(422, {
        detail: {
          prompt_suggestion: "Use original styles only.",
          composition_plan_suggestion: {
            chunks: [{ text: "Missing duration" }],
          },
        },
      }),
    );

    await expect(
      generateMusic(
        {
          prompt: "Beatles-style intro",
          musicLengthMs: 8000,
          projectGeneration: 1,
          requestId: REQUEST_ID,
        },
        {
          env: { ELEVENLABS_API_KEY: "test-key" },
          fetch: fetchMusic as typeof fetch,
        },
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message:
        "ElevenLabs rejected the composition plan. Use original styles only. The provider returned a corrected plan that could not be applied automatically.",
      compositionPlanSuggestionUnusable: true,
      compositionPlanSuggestion: undefined,
    });
  });

  it("retries compose immediately when Retry-After is zero", async () => {
    const fetchMusic = vi
      .fn()
      .mockResolvedValueOnce(
        musicErrorResponse(429, {}, { "retry-after": "0" }),
      )
      .mockResolvedValue(musicResponse([Uint8Array.from([1])]));
    const sleep = vi.fn();

    const data = await generateMusic(
      {
        prompt: "Driving techno",
        musicLengthMs: 8000,
        projectGeneration: 1,
        requestId: REQUEST_ID,
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic as typeof fetch,
        sleep,
        retryDelayDeps: { random: () => 0 },
      },
    );

    expect(fetchMusic).toHaveBeenCalledTimes(2);
    expect(sleep).not.toHaveBeenCalled();
    expect(data).toEqual(Uint8Array.from([1]));
  });

  it("times out when the deadline is exhausted even with Retry-After zero", async () => {
    let nowMs = 0;
    const fetchMusic = vi.fn().mockImplementation(async () => {
      nowMs = 90_000;
      return musicErrorResponse(429, {}, { "retry-after": "0" });
    });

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
          fetch: fetchMusic as typeof fetch,
          now: () => nowMs,
          retryDelayDeps: { random: () => 0 },
        },
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: "ElevenLabs music generation timed out.",
    });
    expect(fetchMusic).toHaveBeenCalledOnce();
  });

  it("sends composition_plan without music_length_ms for plan-based requests", async () => {
    const fetchMusic = vi.fn().mockResolvedValue(
      musicResponse([Uint8Array.from([4, 5, 6])]),
    );

    const data = await generateMusic(
      {
        compositionPlan: createGenerationCompositionPlan([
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
        ]),
        projectGeneration: 2,
        requestId: REQUEST_ID,
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic as typeof fetch,
      },
    );

    expect(fetchMusic).toHaveBeenCalledOnce();
    const [, options] = fetchMusic.mock.calls[0] as [string, RequestInit];
    const requestBody = JSON.parse(String(options.body)) as Record<string, unknown>;
    expect(requestBody).toEqual({
      store_for_inpainting: true,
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
      model_id: "music_v2_5",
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
          fetch: fetchMusic as typeof fetch,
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
        fetch: fetchMusic as typeof fetch,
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
        fetch: fetchMusic as typeof fetch,
        signal: controller.signal,
      },
    );

    queueMicrotask(() => controller.abort());
    await expect(promise).rejects.toBeInstanceOf(MusicCancelledError);
  });
});

describe("generateMusicWithDetailedStream", () => {
  async function requestBodyFor(request: object) {
    const fetchMusic = vi.fn().mockResolvedValue(
      detailedMusicStreamResponse(Uint8Array.from([9, 8, 7])),
    );
    const result = await generateMusicWithDetailedStream(
      { projectGeneration: 0, requestId: REQUEST_ID, ...request } as MusicGenerationRequest,
      { env: { ELEVENLABS_API_KEY: "test-key" }, fetch: fetchMusic as typeof fetch },
    );
    const [, options] = fetchMusic.mock.calls[0] as [string, RequestInit];
    return { result, body: JSON.parse(String(options.body)) };
  }

  it("puts lyrics after the prompt, and keeps them out of the saved prompt", async () => {
    const { result, body } = await requestBodyFor({
      prompt: "Indie folk",
      lyrics: "[Verse 1]\nPaper boats",
      musicLengthMs: 480_000,
      forceInstrumental: false,
    });
    expect(body).toMatchObject({
      prompt: "Indie folk\n\nLyrics:\n[Verse 1]\nPaper boats",
      music_length_ms: 480_000,
      force_instrumental: false,
    });
    expect(result.metadata.providerPrompt).toBe("Indie folk");
  });

  it("sends nothing when the prompt and lyrics are too long together", async () => {
    await expect(
      requestBodyFor({
        prompt: "a".repeat(1_000),
        lyrics: "b".repeat(3_500),
        musicLengthMs: 60_000,
      }),
    ).rejects.toThrow("Nothing was generated");
  });

  it("does not make a plan with vocals instrumental", async () => {
    const { body } = await requestBodyFor({
      compositionPlan: createGenerationCompositionPlan([
        {
          text: "[Verse]\nPaper boats",
          durationMs: 5000,
          positiveStyles: ["folk"],
          negativeStyles: [],
        },
      ]),
    });
    expect(body).not.toHaveProperty("force_instrumental");
  });
});

describe("composeMusicWithDetailedStream", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("calls the detailed stream endpoint with timestamp and waveform flags", async () => {
    const fetchMusic = vi.fn().mockResolvedValue(
      detailedMusicStreamResponse(Uint8Array.from([9, 8, 7])),
    );

    const result = await composeMusicWithDetailedStream(
      {
        prompt: "Warm lo-fi beat",
        music_length_ms: 10000,
        force_instrumental: true,
      },
      {
        clientRequestId: REQUEST_ID,
        generationMode: "prompt",
        providerPrompt: "Warm lo-fi beat",
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic as typeof fetch,
      },
      Date.now() + 60_000,
    );

    expect(fetchMusic).toHaveBeenCalledOnce();
    const [url, options] = fetchMusic.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(DETAILED_STREAM_URL);
    expect(options.headers).toMatchObject({
      Accept: "text/event-stream",
    });
    const requestBody = JSON.parse(String(options.body)) as Record<string, unknown>;
    expect(requestBody).toMatchObject({
      prompt: "Warm lo-fi beat",
      music_length_ms: 10000,
      model_id: "music_v2_5",
      force_instrumental: true,
      with_timestamps: true,
      with_waveform_visual: true,
      store_for_inpainting: true,
    });
    expect(result.audio).toEqual(Uint8Array.from([9, 8, 7]));
  });

  it("throttles receiving-audio progress callbacks", async () => {
    const onProgress = vi.fn();
    const fetchMusic = vi.fn().mockResolvedValue(
      detailedMusicStreamResponse(Uint8Array.from([1, 2, 3, 4, 5])),
    );

    await composeMusicWithDetailedStream(
      {
        prompt: "Warm lo-fi beat",
        music_length_ms: 10000,
        force_instrumental: true,
      },
      {
        clientRequestId: REQUEST_ID,
        generationMode: "prompt",
        providerPrompt: "Warm lo-fi beat",
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic as typeof fetch,
        onProgress,
        now: () => 0,
      },
      Date.now() + 60_000,
    );

    const receivingPhases = onProgress.mock.calls.filter(
      ([phase]) => phase === "receiving-audio",
    );
    expect(receivingPhases.length).toBeLessThanOrEqual(2);
    expect(onProgress).toHaveBeenCalledWith(
      "finalizing",
      expect.objectContaining({
        audioChunkCount: expect.any(Number),
        decodedAudioBytes: expect.any(Number),
      }),
    );
    expect(onProgress).not.toHaveBeenCalledWith("complete", expect.anything());
  });

  it("ends detailed stream progress at finalizing before IPC import", async () => {
    const onProgress = vi.fn();
    const fetchMusic = vi.fn().mockResolvedValue(
      detailedMusicStreamResponse(Uint8Array.from([9, 8, 7])),
    );

    await composeMusicWithDetailedStream(
      {
        prompt: "Warm lo-fi beat",
        music_length_ms: 10000,
        force_instrumental: true,
      },
      {
        clientRequestId: REQUEST_ID,
        generationMode: "prompt",
        providerPrompt: "Warm lo-fi beat",
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic as typeof fetch,
        onProgress,
      },
      Date.now() + 60_000,
    );

    const phases = onProgress.mock.calls.map(([phase]) => phase);
    expect(phases.at(-1)).toBe("finalizing");
    expect(phases).not.toContain("complete");
  });

  it("surfaces specific parser failures without losing bounded messages", async () => {
    const malformedFetch = vi.fn().mockResolvedValue(
      new Response(
        streamFromChunks([
          new TextEncoder().encode(
            encodeSseFrame({
              event: "song_metadata",
              data: "{bad-json",
            }),
          ),
        ]),
        { status: 200 },
      ),
    );
    await expect(
      composeMusicWithDetailedStream(
        {
          prompt: "Warm lo-fi beat",
          music_length_ms: 10000,
          force_instrumental: true,
        },
        {
          clientRequestId: REQUEST_ID,
          generationMode: "prompt",
          providerPrompt: "Warm lo-fi beat",
        },
        {
          env: { ELEVENLABS_API_KEY: "test-key" },
          fetch: malformedFetch,
        },
        Date.now() + 60_000,
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: "ElevenLabs returned malformed stream metadata.",
    });

    const invalidAudioFetch = vi.fn().mockResolvedValue(
      new Response(
        streamFromChunks([
          new TextEncoder().encode(
            [
              encodeSseFrame({
                event: "audio_chunk",
                data: JSON.stringify({ audio_base64: "!!!" }),
              }),
              encodeSseFrame({ event: "done", data: "[DONE]" }),
            ].join(""),
          ),
        ]),
        { status: 200 },
      ),
    );
    await expect(
      composeMusicWithDetailedStream(
        {
          prompt: "Warm lo-fi beat",
          music_length_ms: 10000,
          force_instrumental: true,
        },
        {
          clientRequestId: REQUEST_ID,
          generationMode: "prompt",
          providerPrompt: "Warm lo-fi beat",
        },
        {
          env: { ELEVENLABS_API_KEY: "test-key" },
          fetch: invalidAudioFetch,
        },
        Date.now() + 60_000,
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: "ElevenLabs returned invalid stream audio.",
    });

    const truncatedFetch = vi.fn().mockResolvedValue(
      new Response(
        streamFromChunks([
          new TextEncoder().encode(
            encodeSseFrame({
              event: "audio_chunk",
              data: JSON.stringify({
                audio_base64: Buffer.from([1]).toString("base64"),
              }),
            }),
          ),
        ]),
        { status: 200 },
      ),
    );
    await expect(
      composeMusicWithDetailedStream(
        {
          prompt: "Warm lo-fi beat",
          music_length_ms: 10000,
          force_instrumental: true,
        },
        {
          clientRequestId: REQUEST_ID,
          generationMode: "prompt",
          providerPrompt: "Warm lo-fi beat",
        },
        {
          env: { ELEVENLABS_API_KEY: "test-key" },
          fetch: truncatedFetch,
        },
        Date.now() + 60_000,
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: "ElevenLabs music stream ended before completion.",
    });
  });

  it("redacts api keys from structured stream provider errors", async () => {
    const apiKey = "super-secret-stream-key";
    const fetchMusic = vi.fn().mockResolvedValue(
      detailedMusicStreamResponse(Uint8Array.from([1]), [
        {
          event: "error",
          data: {
            message: `Invalid request for key ${apiKey}`,
            request_id: "req-redact",
          },
        },
      ]),
    );

    await expect(
      composeMusicWithDetailedStream(
        {
          prompt: "Warm lo-fi beat",
          music_length_ms: 10000,
          force_instrumental: true,
        },
        {
          clientRequestId: REQUEST_ID,
          generationMode: "prompt",
          providerPrompt: "Warm lo-fi beat",
        },
        {
          env: { ELEVENLABS_API_KEY: apiKey },
          fetch: fetchMusic as typeof fetch,
        },
        Date.now() + 60_000,
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: "ElevenLabs music generation failed.",
      requestId: "req-redact",
    });
  });

  it("rejects non-200 detailed stream responses without opening the body", async () => {
    const fetchMusic = vi.fn().mockResolvedValue(
      musicErrorResponse(401, { detail: "Invalid API key" }),
    );

    await expect(
      composeMusicWithDetailedStream(
        {
          prompt: "Warm lo-fi beat",
          music_length_ms: 10000,
          force_instrumental: true,
        },
        {
          clientRequestId: REQUEST_ID,
          generationMode: "prompt",
          providerPrompt: "Warm lo-fi beat",
        },
        {
          env: { ELEVENLABS_API_KEY: "test-key" },
          fetch: fetchMusic as typeof fetch,
        },
        Date.now() + 60_000,
      ),
    ).rejects.toBeInstanceOf(MusicGenerationError);
    expect(fetchMusic).toHaveBeenCalledOnce();
  });

  it("throws MusicCancelledError when detailed stream fetch is aborted via deps signal", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchMusic = vi.fn();

    await expect(
      composeMusicWithDetailedStream(
        {
          prompt: "Warm lo-fi beat",
          music_length_ms: 10000,
          force_instrumental: true,
        },
        {
          clientRequestId: REQUEST_ID,
          generationMode: "prompt",
          providerPrompt: "Warm lo-fi beat",
        },
        {
          env: { ELEVENLABS_API_KEY: "test-key" },
          fetch: fetchMusic as typeof fetch,
          signal: controller.signal,
        },
        Date.now() + 60_000,
      ),
    ).rejects.toBeInstanceOf(MusicCancelledError);
    expect(fetchMusic).not.toHaveBeenCalled();
  });

  it("continues generation when progress callbacks throw", async () => {
    const onProgress = vi
      .fn()
      .mockImplementationOnce(() => {})
      .mockImplementationOnce(() => {
        throw new Error("ui progress failed");
      })
      .mockImplementation(() => {});
    const fetchMusic = vi.fn().mockResolvedValue(
      detailedMusicStreamResponse(Uint8Array.from([7, 8])),
    );

    const result = await composeMusicWithDetailedStream(
      {
        prompt: "Warm lo-fi beat",
        music_length_ms: 10000,
        force_instrumental: true,
      },
      {
        clientRequestId: REQUEST_ID,
        generationMode: "prompt",
        providerPrompt: "Warm lo-fi beat",
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic as typeof fetch,
        onProgress,
      },
      Date.now() + 60_000,
    );

    expect(result.audio).toEqual(Uint8Array.from([7, 8]));
    expect(result.streamMetrics).toEqual({
      audioChunkCount: expect.any(Number),
      decodedAudioBytes: expect.any(Number),
    });
    expect(onProgress).not.toHaveBeenCalledWith("complete", expect.anything());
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
        fetch: fetchMusic as typeof fetch,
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
      model_id: "music_v2_5",
    });
    expect(plan).toEqual({
      chunks: [
        {
          kind: "generation",
          text: "Intro with soft pads",
          durationMs: 5000,
          positiveStyles: ["ambient", "warm"],
          negativeStyles: ["harsh"],
          contextAdherence: "high",
        },
        {
          kind: "generation",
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
          fetch: fetchMusic as typeof fetch,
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
          fetch: fetchMusic as typeof fetch,
          signal: controller.signal,
        },
      ),
    ).rejects.toBeInstanceOf(MusicCancelledError);
    expect(fetchMusic).not.toHaveBeenCalled();
  });

  it("times out when plan response JSON stalls until the deadline", async () => {
    vi.useFakeTimers();
    try {
      const fetchMusic = vi.fn().mockResolvedValue(
        new Response(
          new ReadableStream({
            pull() {
              return new Promise(() => {});
            },
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
      );

      const promise = draftCompositionPlan(
        {
          prompt: "Ambient pads",
          musicLengthMs: 5000,
          projectGeneration: 0,
          requestId: REQUEST_ID,
        },
        {
          env: { ELEVENLABS_API_KEY: "test-key" },
          fetch: fetchMusic as typeof fetch,
        },
      );
      const assertion = expect(promise).rejects.toMatchObject({
        name: "MusicGenerationError",
        message: "ElevenLabs music generation timed out.",
      });

      await vi.advanceTimersByTimeAsync(60_250);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });

  it("cancels stalled plan response JSON reads with MusicCancelledError", async () => {
    const controller = new AbortController();
    const fetchMusic = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ "Content-Type": "application/json" }),
      json: () => new Promise(() => {}),
      body: {
        cancel: vi.fn().mockResolvedValue(undefined),
      },
    } as unknown as Response);

    const promise = draftCompositionPlan(
      {
        prompt: "Ambient pads",
        musicLengthMs: 5000,
        projectGeneration: 0,
        requestId: REQUEST_ID,
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic as typeof fetch,
        signal: controller.signal,
      },
    );
    const assertion = expect(promise).rejects.toBeInstanceOf(MusicCancelledError);

    queueMicrotask(() => controller.abort());
    await assertion;
  });

  it("retries plan drafting immediately when Retry-After is zero", async () => {
    const fetchMusic = vi
      .fn()
      .mockResolvedValueOnce(
        musicErrorResponse(429, {}, { "retry-after": "0" }),
      )
      .mockResolvedValue(
        new Response(
          JSON.stringify({
            chunks: [
              {
                text: "Intro",
                duration_ms: 5000,
                positive_styles: ["ambient"],
              },
            ],
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
      );
    const sleep = vi.fn();

    const plan = await draftCompositionPlan(
      {
        prompt: "Ambient pads",
        musicLengthMs: 5000,
        projectGeneration: 0,
        requestId: REQUEST_ID,
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic as typeof fetch,
        sleep,
        retryDelayDeps: { random: () => 0 },
      },
    );

    expect(fetchMusic).toHaveBeenCalledTimes(2);
    expect(sleep).not.toHaveBeenCalled();
    expect(plan.chunks).toHaveLength(1);
  });

  it("retries plan drafting on 503 and transient network failures", async () => {
    const fetchMusic = vi
      .fn()
      .mockResolvedValueOnce(musicErrorResponse(503))
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValue(
        new Response(
          JSON.stringify({
            chunks: [
              {
                text: "Intro",
                duration_ms: 5000,
                positive_styles: ["ambient"],
              },
            ],
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
      );
    const sleep = vi.fn().mockResolvedValue(undefined);

    const plan = await draftCompositionPlan(
      {
        prompt: "Ambient pads",
        musicLengthMs: 5000,
        projectGeneration: 0,
        requestId: REQUEST_ID,
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic as typeof fetch,
        sleep,
        retryDelayDeps: { random: () => 0 },
      },
    );

    expect(fetchMusic).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
    expect(plan.chunks).toHaveLength(1);
  });

  it("does not retry non-retryable plan 4xx failures", async () => {
    const fetchMusic = vi.fn().mockResolvedValue(
      musicErrorResponse(422, { detail: { status: "bad_prompt" } }),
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
          fetch: fetchMusic as typeof fetch,
        },
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: "ElevenLabs rejected the music generation request.",
    });
    expect(fetchMusic).toHaveBeenCalledOnce();
  });

  it("includes source_composition_plan when revising an existing plan", async () => {
    const sourcePlan = createGenerationCompositionPlan([
      {
        text: "[Intro]",
        durationMs: 5000,
        positiveStyles: ["ambient"],
        negativeStyles: [],
      },
    ]);
    const fetchMusic = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          chunks: [
            {
              text: "[Intro] revised",
              duration_ms: 5000,
              positive_styles: ["ambient"],
            },
          ],
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      ),
    );

    await draftCompositionPlan(
      {
        prompt: "Make the intro brighter",
        musicLengthMs: 5000,
        sourceCompositionPlan: {
          chunks: sourcePlan.chunks.filter((chunk) => chunk.kind === "generation"),
        },
        projectGeneration: 0,
        requestId: REQUEST_ID,
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic as typeof fetch,
      },
    );

    const [, options] = fetchMusic.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(options.body))).toEqual({
      prompt: "Make the intro brighter",
      music_length_ms: 5000,
      model_id: "music_v2_5",
      source_composition_plan: {
        chunks: [
          {
            text: "[Intro]",
            duration_ms: 5000,
            positive_styles: ["ambient"],
            negative_styles: [],
          },
        ],
      },
    });
  });
});

describe("inpaintMusic", () => {
  const INPAINT_REQUEST = {
    requestId: REQUEST_ID,
    projectGeneration: 0,
    assetPath: "assets/clip.mp3",
    sourceWindowMs: { startMs: 0, endMs: 10_000 },
    replaceRangeMs: { startMs: 3_000, endMs: 6_000 },
    replacement: {
      text: "[Edit] Warmer tone",
      positiveStyles: ["warm"],
      negativeStyles: [] as string[],
    },
    confirmUploadCost: false,
  };
  const MP3_BYTES = Uint8Array.from([0xff, 0xfb, 0x90, 0x00, 0x00, 0x00, 0x00]);

  function inpaintDeps(
    overrides: Parameters<typeof inpaintMusic>[1] = {},
  ): NonNullable<Parameters<typeof inpaintMusic>[1]> {
    return {
      env: { ELEVENLABS_API_KEY: "test-key" },
      uploadCache: createMusicUploadCache(),
      ...overrides,
    };
  }

  function mockInpaintFetch(handlers: {
    upload?: Response | (() => Response | Promise<Response>);
    compose?: Response | (() => Response | Promise<Response>);
  }) {
    const fallback = musicErrorResponse(500);
    return vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/upload")) {
        const response = handlers.upload;
        return typeof response === "function" ? response() : (response ?? fallback);
      }
      const response = handlers.compose;
      return typeof response === "function" ? response() : (response ?? fallback);
    });
  }

  it("refuses to change more than ElevenLabs can make before asking to upload", async () => {
    const edit = (endMs: number) =>
      inpaintMusic(
        {
          ...INPAINT_REQUEST,
          sourceWindowMs: { startMs: 0, endMs: 180_000 },
          replaceRangeMs: { startMs: 0, endMs },
        },
        inpaintDeps(),
      );
    await expect(edit(120_001)).rejects.toThrow(/up to 120 seconds at a time/);
    await expect(edit(120_000)).resolves.toMatchObject({ requiresUpload: true });
  });

  it("refuses to extend a clip past what can be saved before asking to upload", async () => {
    const extend = (endMs: number) =>
      extendMusic(
        {
          requestId: REQUEST_ID,
          projectGeneration: 0,
          assetPath: "assets/clip.mp3",
          place: "end",
          atMs: endMs,
          sourceWindowMs: { startMs: 0, endMs },
          fileMs: endMs,
          addedMs: 60_000,
          prompt: "An outro",
          confirmUploadCost: false,
        },
        inpaintDeps(),
      );
    await expect(extend(300_000)).rejects.toThrow(/up to 344 seconds together/);
    await expect(extend(280_000)).resolves.toMatchObject({ requiresUpload: true });
  });

  it("returns confirmation required when upload is needed without consent", async () => {
    const readAsset = vi.fn();
    const result = await inpaintMusic(
      { ...INPAINT_REQUEST, confirmUploadCost: false },
      inpaintDeps({ readAsset }),
    );

    expect(result).toMatchObject({
      kind: "music-inpaint-confirmation-required",
      requiresUpload: true,
    });
    expect(readAsset).not.toHaveBeenCalled();
  });

  it("uploads with detected MIME type when confirmation is granted", async () => {
    const fetchMusic = mockInpaintFetch({
      upload: new Response(JSON.stringify({ song_id: "uploaded-song" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
      compose: new Response(streamFromChunks([Uint8Array.from([9, 8, 7])]), {
        status: 200,
        headers: { "song-id": "new-song" },
      }),
    });

    await inpaintMusic(
      { ...INPAINT_REQUEST, confirmUploadCost: true },
      inpaintDeps({
        fetch: fetchMusic as typeof fetch,
        readAsset: async () => MP3_BYTES,
      }),
    );

    const uploadInit = (fetchMusic.mock.calls[0] as unknown as [RequestInfo, RequestInit])[1];
    const formData = uploadInit.body as FormData;
    const file = formData.get("file") as File;
    expect(file.name).toBe("clip.mp3");
    expect(file.type).toBe("audio/mpeg");
  });

  it("uploads wav assets with audio/wav MIME type", async () => {
    const wavBytes = Uint8Array.from([
      ..."RIFF".split("").map((c) => c.charCodeAt(0)),
      0,
      0,
      0,
      0,
      ..."WAVE".split("").map((c) => c.charCodeAt(0)),
      0,
      0,
      0,
      0,
    ]);
    const fetchMusic = mockInpaintFetch({
      upload: new Response(JSON.stringify({ song_id: "uploaded-song" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
      compose: new Response(streamFromChunks([Uint8Array.from([9, 8, 7])]), {
        status: 200,
        headers: { "song-id": "new-song" },
      }),
    });

    await inpaintMusic(
      {
        ...INPAINT_REQUEST,
        assetPath: "assets/clip.wav",
        confirmUploadCost: true,
      },
      inpaintDeps({
        fetch: fetchMusic as typeof fetch,
        readAsset: async () => wavBytes,
      }),
    );

    const uploadInit = (fetchMusic.mock.calls[0] as unknown as [RequestInfo, RequestInit])[1];
    const formData = uploadInit.body as FormData;
    const file = formData.get("file") as File;
    expect(file.name).toBe("clip.wav");
    expect(file.type).toBe("audio/wav");
  });

  it("rejects unsupported audio before provider upload", async () => {
    await expect(
      inpaintMusic(
        { ...INPAINT_REQUEST, confirmUploadCost: true },
        inpaintDeps({
          readAsset: async () => Uint8Array.from([0, 1, 2, 3]),
        }),
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: expect.stringMatching(/not a supported audio file/i),
    });
  });

  it("rejects extension/signature mismatches before provider upload", async () => {
    const wavBytes = Uint8Array.from([
      ..."RIFF".split("").map((c) => c.charCodeAt(0)),
      0,
      0,
      0,
      0,
      ..."WAVE".split("").map((c) => c.charCodeAt(0)),
    ]);
    await expect(
      inpaintMusic(
        {
          ...INPAINT_REQUEST,
          assetPath: "assets/clip.mp3",
          confirmUploadCost: true,
        },
        inpaintDeps({
          readAsset: async () => wavBytes,
        }),
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: expect.stringMatching(/extension does not match file contents/i),
    });
  });

  it("skips upload when providerSongId is present and sends inpaint plan", async () => {
    const fetchMusic = vi.fn().mockResolvedValue(
      new Response(streamFromChunks([Uint8Array.from([9, 8, 7])]), {
        status: 200,
        headers: { "song-id": "new-song" },
      }),
    );

    const result = await inpaintMusic(
      {
        ...INPAINT_REQUEST,
        providerSongId: "stored-song",
        sourceWindowMs: { startMs: 2_000, endMs: 12_000 },
        replaceRangeMs: { startMs: 5_000, endMs: 9_000 },
      },
      inpaintDeps({ fetch: fetchMusic }),
    );

    expect("audio" in result && result.audio).toEqual(Uint8Array.from([9, 8, 7]));
    const [, options] = fetchMusic.mock.calls[0] as [string, RequestInit];
    const requestBody = JSON.parse(String(options.body)) as Record<string, unknown>;
    expect(requestBody.store_for_inpainting).toBe(true);
    expect(requestBody.composition_plan).toEqual({
      chunks: [
        {
          song_id: "stored-song",
          range: { start_ms: 2000, end_ms: 5000 },
        },
        {
          text: "[Edit] Warmer tone",
          duration_ms: 4000,
          positive_styles: ["warm"],
          negative_styles: [],
        },
        {
          song_id: "stored-song",
          range: { start_ms: 9000, end_ms: 12000 },
        },
      ],
    });
  });

  it("throws when inpaint compose succeeds without a reusable song ID", async () => {
    const fetchMusic = vi.fn().mockResolvedValue(
      new Response(streamFromChunks([Uint8Array.from([9, 8, 7])]), {
        status: 200,
        headers: { "request-id": "req-no-song" },
      }),
    );

    await expect(
      inpaintMusic(
        {
          ...INPAINT_REQUEST,
          providerSongId: "stored-song",
        },
        inpaintDeps({ fetch: fetchMusic }),
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message:
        "ElevenLabs inpainting succeeded but did not return a reusable song ID.",
    });
  });

  it("normalizes upload 422 copyright diagnostics with request ID", async () => {
    const fetchMusic = mockInpaintFetch({
      upload: musicErrorResponse(
        422,
        {
          detail: {
            prompt_suggestion: "Avoid copyrighted lyrics in uploaded audio.",
          },
        },
        { "request-id": "req-upload-422" },
      ),
    });

    await expect(
      inpaintMusic(
        { ...INPAINT_REQUEST, confirmUploadCost: true },
        inpaintDeps({
          fetch: fetchMusic as typeof fetch,
          readAsset: async () => MP3_BYTES,
        }),
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message:
        "ElevenLabs rejected the music generation request. Avoid copyrighted lyrics in uploaded audio. (Request ID: req-upload-422)",
      requestId: "req-upload-422",
    });
  });

  it("exhausts upload retries for repeated 429 responses", async () => {
    const fetchMusic = mockInpaintFetch({
      upload: musicErrorResponse(
        429,
        { detail: { status: "rate_limited" } },
        { "retry-after": "1", "request-id": "req-upload-429" },
      ),
    });
    const sleep = vi.fn().mockResolvedValue(undefined);

    await expect(
      inpaintMusic(
        { ...INPAINT_REQUEST, confirmUploadCost: true },
        inpaintDeps({
          fetch: fetchMusic as typeof fetch,
          readAsset: async () => MP3_BYTES,
          sleep,
          retryDelayDeps: { random: () => 0 },
        }),
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message:
        "ElevenLabs rate limit exceeded. Try again in 1 second. (Request ID: req-upload-429)",
      requestId: "req-upload-429",
    });
    expect(fetchMusic).toHaveBeenCalledTimes(4);
    expect(sleep).toHaveBeenCalledTimes(3);
  });

  it("normalizes upload network failures", async () => {
    const fetchMusic = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/upload")) {
        throw new TypeError("fetch failed");
      }
      return musicErrorResponse(500);
    });

    await expect(
      inpaintMusic(
        { ...INPAINT_REQUEST, confirmUploadCost: true },
        inpaintDeps({
          fetch: fetchMusic as typeof fetch,
          readAsset: async () => MP3_BYTES,
        }),
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: "ElevenLabs music generation failed.",
    });
    expect(fetchMusic).toHaveBeenCalledOnce();
  });

  it("distinguishes upload cancellation from timeouts", async () => {
    const controller = new AbortController();
    const fetchMusic = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/upload")) {
        controller.abort();
        throw new DOMException("The operation was aborted.", "AbortError");
      }
      return musicErrorResponse(500);
    });

    await expect(
      inpaintMusic(
        { ...INPAINT_REQUEST, confirmUploadCost: true },
        inpaintDeps({
          fetch: fetchMusic as typeof fetch,
          readAsset: async () => MP3_BYTES,
          signal: controller.signal,
        }),
      ),
    ).rejects.toBeInstanceOf(MusicCancelledError);
  });

  it("reuses cached song ID when compose fails after a successful upload", async () => {
    const uploadCache = createMusicUploadCache();
    const fetchMusic = mockInpaintFetch({
      upload: new Response(JSON.stringify({ song_id: "uploaded-song" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
      compose: musicErrorResponse(422, {
        detail: { prompt_suggestion: "Try a shorter edit." },
      }),
    });
    const deps = inpaintDeps({
      fetch: fetchMusic,
      readAsset: async () => MP3_BYTES,
      uploadCache,
    });

    await expect(
      inpaintMusic({ ...INPAINT_REQUEST, confirmUploadCost: true }, deps),
    ).rejects.toMatchObject({ name: "MusicGenerationError" });

    await expect(
      inpaintMusic({ ...INPAINT_REQUEST, confirmUploadCost: true }, deps),
    ).rejects.toMatchObject({ name: "MusicGenerationError" });

    const uploadCalls = fetchMusic.mock.calls.filter(([url]) =>
      String(url).includes("/upload"),
    );
    expect(uploadCalls).toHaveLength(1);
  });

  it("reuses cached song ID after cancellation following upload", async () => {
    const uploadCache = createMusicUploadCache();
    const controller = new AbortController();
    let composeAttempts = 0;
    const fetchMusic = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/upload")) {
        return new Response(JSON.stringify({ song_id: "uploaded-song" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      composeAttempts += 1;
      if (composeAttempts === 1) {
        controller.abort();
        throw new DOMException("The operation was aborted.", "AbortError");
      }
      return musicErrorResponse(422, {
        detail: { prompt_suggestion: "Try a shorter edit." },
      });
    });
    const readAsset = vi.fn(async () => MP3_BYTES);
    const deps = inpaintDeps({
      fetch: fetchMusic,
      readAsset,
      uploadCache,
      signal: controller.signal,
    });

    await expect(
      inpaintMusic({ ...INPAINT_REQUEST, confirmUploadCost: true }, deps),
    ).rejects.toBeInstanceOf(MusicCancelledError);

    await expect(
      inpaintMusic(
        { ...INPAINT_REQUEST, confirmUploadCost: true },
        { ...deps, signal: undefined },
      ),
    ).rejects.toMatchObject({ name: "MusicGenerationError" });

    expect(readAsset).toHaveBeenCalledTimes(2);
    const uploadCalls = fetchMusic.mock.calls.filter(([url]) =>
      String(url).includes("/upload"),
    );
    expect(uploadCalls).toHaveLength(1);
  });

  it("re-uploads when asset bytes change", async () => {
    const uploadCache = createMusicUploadCache();
    let bytes = MP3_BYTES;
    const fetchMusic = mockInpaintFetch({
      upload: new Response(JSON.stringify({ song_id: "uploaded-song" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
      compose: musicErrorResponse(422, { detail: { status: "bad_prompt" } }),
    });
    const deps = inpaintDeps({
      fetch: fetchMusic,
      readAsset: async () => bytes,
      uploadCache,
    });

    await expect(
      inpaintMusic({ ...INPAINT_REQUEST, confirmUploadCost: true }, deps),
    ).rejects.toMatchObject({ name: "MusicGenerationError" });

    bytes = Uint8Array.from([...MP3_BYTES, 0xff]);
    await expect(
      inpaintMusic({ ...INPAINT_REQUEST, confirmUploadCost: true }, deps),
    ).rejects.toMatchObject({ name: "MusicGenerationError" });

    const uploadCalls = fetchMusic.mock.calls.filter(([url]) =>
      String(url).includes("/upload"),
    );
    expect(uploadCalls).toHaveLength(2);
  });

  it("does not cache failed uploads", async () => {
    const uploadCache = createMusicUploadCache();
    const fetchMusic = mockInpaintFetch({
      upload: musicErrorResponse(422, {
        detail: { prompt_suggestion: "Upload rejected." },
      }),
    });
    const deps = inpaintDeps({
      fetch: fetchMusic,
      readAsset: async () => MP3_BYTES,
      uploadCache,
    });

    await expect(
      inpaintMusic({ ...INPAINT_REQUEST, confirmUploadCost: true }, deps),
    ).rejects.toMatchObject({ name: "MusicGenerationError" });
    expect(uploadCache.size()).toBe(0);

    await expect(
      inpaintMusic({ ...INPAINT_REQUEST, confirmUploadCost: true }, deps),
    ).rejects.toMatchObject({ name: "MusicGenerationError" });

    const uploadCalls = fetchMusic.mock.calls.filter(([url]) =>
      String(url).includes("/upload"),
    );
    expect(uploadCalls).toHaveLength(2);
  });

  it("preserves empty asset read errors as structured local failures", async () => {
    await expect(
      inpaintMusic(
        { ...INPAINT_REQUEST, confirmUploadCost: true },
        inpaintDeps({
          readAsset: async () => {
            throw new AssetPathError("Audio asset file is empty.");
          },
        }),
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: "Audio asset file is empty.",
    });
  });

  it("preserves oversize asset read errors without exposing paths", async () => {
    await expect(
      inpaintMusic(
        { ...INPAINT_REQUEST, confirmUploadCost: true },
        inpaintDeps({
          readAsset: async () => {
            throw new AssetPathError("Audio asset exceeds the 50 MB limit.");
          },
        }),
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: "Audio asset exceeds the 50 MB limit.",
    });
  });

  it("preserves symlink and traversal asset read errors", async () => {
    await expect(
      inpaintMusic(
        { ...INPAINT_REQUEST, confirmUploadCost: true },
        inpaintDeps({
          readAsset: async () => {
            throw new AssetPathError("Refusing to use a symlinked asset path.");
          },
        }),
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: "Refusing to use a symlinked asset path.",
    });
  });

  it("maps stale project generation read failures to a safe message", async () => {
    await expect(
      inpaintMusic(
        { ...INPAINT_REQUEST, confirmUploadCost: true },
        inpaintDeps({
          readAsset: async () => {
            throw new StaleImportError();
          },
        }),
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: STALE_PROJECT_GENERATION_MESSAGE,
    });
  });

  it("redacts unknown readAsset failures to a generic provider message", async () => {
    await expect(
      inpaintMusic(
        { ...INPAINT_REQUEST, confirmUploadCost: true },
        inpaintDeps({
          readAsset: async () => {
            throw new Error("ENOENT: /Users/me/secret/assets/clip.mp3");
          },
        }),
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: "ElevenLabs music generation failed.",
    });
  });
});

describe("generateMusicWithReference", () => {
  const REFERENCE_REQUEST = {
    requestId: REQUEST_ID,
    projectGeneration: 0,
    assetPath: "assets/clip.mp3",
    referenceRangeMs: { startMs: 1_000, endMs: 5_000 },
    outputDurationMs: 8_000,
    generation: {
      text: "[Layer] Driving drums",
      positiveStyles: ["driving"],
      negativeStyles: [] as string[],
    },
    conditionStrength: "high" as const,
    confirmUploadCost: false,
  };
  const MP3_BYTES = Uint8Array.from([0xff, 0xfb, 0x90, 0x00, 0x00, 0x00, 0x00]);

  function referenceDeps(
    overrides: Parameters<typeof generateMusicWithReference>[1] = {},
  ) {
    return {
      env: { ELEVENLABS_API_KEY: "test-key" },
      uploadCache: createMusicUploadCache(),
      ...overrides,
    };
  }

  function mockReferenceFetch(handlers: {
    upload?: Response | (() => Response | Promise<Response>);
    compose?: Response | (() => Response | Promise<Response>);
  }) {
    const fallback = musicErrorResponse(500);
    return vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/upload")) {
        const response = handlers.upload;
        return typeof response === "function" ? response() : (response ?? fallback);
      }
      const response = handlers.compose;
      return typeof response === "function" ? response() : (response ?? fallback);
    });
  }

  it("returns confirmation required when upload is needed without consent", async () => {
    const readAsset = vi.fn();
    const result = await generateMusicWithReference(
      { ...REFERENCE_REQUEST, confirmUploadCost: false },
      referenceDeps({ readAsset }),
    );

    expect(result).toMatchObject({
      kind: "music-reference-conditioning-confirmation-required",
      requiresUpload: true,
    });
    expect(readAsset).not.toHaveBeenCalled();
  });

  it("sends conditioning_ref on a single generation chunk and stores the result for later edits", async () => {
    const fetchMusic = mockReferenceFetch({
      upload: new Response(JSON.stringify({ song_id: "uploaded-song" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
      compose: new Response(streamFromChunks([Uint8Array.from([9, 8, 7])]), {
        status: 200,
        headers: { "song-id": "new-song" },
      }),
    });

    await generateMusicWithReference(
      { ...REFERENCE_REQUEST, confirmUploadCost: true },
      referenceDeps({
        fetch: fetchMusic as typeof fetch,
        readAsset: async () => MP3_BYTES,
      }),
    );

    const composeCall = fetchMusic.mock.calls.find(
      ([url]) => String(url).includes("/v1/music?"),
    );
    expect(composeCall).toBeDefined();
    const [, options] = composeCall as unknown as [string, RequestInit];
    const requestBody = JSON.parse(String(options.body)) as Record<string, unknown>;
    expect(requestBody.prompt).toBeUndefined();
    expect(requestBody.force_instrumental).toBeUndefined();
    expect(requestBody.store_for_inpainting).toBe(true);
    expect(requestBody.composition_plan).toEqual({
      chunks: [
        {
          text: "[Layer] Driving drums",
          duration_ms: 8000,
          positive_styles: ["driving"],
          negative_styles: [],
          conditioning_ref: {
            song_id: "uploaded-song",
            range: { start_ms: 1000, end_ms: 5000 },
          },
          condition_strength: "high",
        },
      ],
    });
  });

  it("skips upload when providerSongId is present", async () => {
    const fetchMusic = vi.fn().mockResolvedValue(
      new Response(streamFromChunks([Uint8Array.from([9, 8, 7])]), {
        status: 200,
        headers: { "song-id": "new-song" },
      }),
    );
    const readAsset = vi.fn();

    await generateMusicWithReference(
      {
        ...REFERENCE_REQUEST,
        providerSongId: "stored-song",
      },
      referenceDeps({ fetch: fetchMusic, readAsset }),
    );

    expect(readAsset).not.toHaveBeenCalled();
    expect(fetchMusic).toHaveBeenCalledOnce();
  });

  it("returns reference-specific confirmation without side effects", async () => {
    const readAsset = vi.fn();
    const result = await generateMusicWithReference(
      { ...REFERENCE_REQUEST, confirmUploadCost: false },
      referenceDeps({ readAsset }),
    );

    expect(result).toMatchObject({
      kind: "music-reference-conditioning-confirmation-required",
      requiresUpload: true,
    });
    expect(readAsset).not.toHaveBeenCalled();
  });

  it("reuses cached song ID when compose fails after a successful upload", async () => {
    const uploadCache = createMusicUploadCache();
    const fetchMusic = mockReferenceFetch({
      upload: new Response(JSON.stringify({ song_id: "uploaded-song" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
      compose: musicErrorResponse(422, {
        detail: { prompt_suggestion: "Try a shorter layer." },
      }),
    });
    const deps = referenceDeps({
      fetch: fetchMusic,
      readAsset: async () => MP3_BYTES,
      uploadCache,
    });

    await expect(
      generateMusicWithReference(
        { ...REFERENCE_REQUEST, confirmUploadCost: true },
        deps,
      ),
    ).rejects.toMatchObject({ name: "MusicGenerationError" });

    await expect(
      generateMusicWithReference(
        { ...REFERENCE_REQUEST, confirmUploadCost: true },
        deps,
      ),
    ).rejects.toMatchObject({ name: "MusicGenerationError" });

    const uploadCalls = fetchMusic.mock.calls.filter(([url]) =>
      String(url).includes("/upload"),
    );
    expect(uploadCalls).toHaveLength(1);
  });

  it("reuses cached song ID after cancellation following upload", async () => {
    const uploadCache = createMusicUploadCache();
    const controller = new AbortController();
    let composeAttempts = 0;
    const fetchMusic = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/upload")) {
        return new Response(JSON.stringify({ song_id: "uploaded-song" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      composeAttempts += 1;
      if (composeAttempts === 1) {
        controller.abort();
        throw new DOMException("The operation was aborted.", "AbortError");
      }
      return musicErrorResponse(422, {
        detail: { prompt_suggestion: "Try a shorter layer." },
      });
    });
    const readAsset = vi.fn(async () => MP3_BYTES);
    const deps = referenceDeps({
      fetch: fetchMusic,
      readAsset,
      uploadCache,
      signal: controller.signal,
    });

    await expect(
      generateMusicWithReference(
        { ...REFERENCE_REQUEST, confirmUploadCost: true },
        deps,
      ),
    ).rejects.toBeInstanceOf(MusicCancelledError);

    await expect(
      generateMusicWithReference(
        { ...REFERENCE_REQUEST, confirmUploadCost: true },
        { ...deps, signal: undefined },
      ),
    ).rejects.toMatchObject({ name: "MusicGenerationError" });

    const uploadCalls = fetchMusic.mock.calls.filter(([url]) =>
      String(url).includes("/upload"),
    );
    expect(uploadCalls).toHaveLength(1);
  });

  it("re-uploads when asset bytes change", async () => {
    const uploadCache = createMusicUploadCache();
    let bytes = MP3_BYTES;
    const fetchMusic = mockReferenceFetch({
      upload: new Response(JSON.stringify({ song_id: "uploaded-song" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
      compose: musicErrorResponse(422, { detail: { status: "bad_prompt" } }),
    });
    const deps = referenceDeps({
      fetch: fetchMusic,
      readAsset: async () => bytes,
      uploadCache,
    });

    await expect(
      generateMusicWithReference(
        { ...REFERENCE_REQUEST, confirmUploadCost: true },
        deps,
      ),
    ).rejects.toMatchObject({ name: "MusicGenerationError" });

    bytes = Uint8Array.from([...MP3_BYTES, 0xff]);
    await expect(
      generateMusicWithReference(
        { ...REFERENCE_REQUEST, confirmUploadCost: true },
        deps,
      ),
    ).rejects.toMatchObject({ name: "MusicGenerationError" });

    const uploadCalls = fetchMusic.mock.calls.filter(([url]) =>
      String(url).includes("/upload"),
    );
    expect(uploadCalls).toHaveLength(2);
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

describe("separateMusicStems", () => {
  const STEM_REQUEST = {
    requestId: REQUEST_ID,
    projectGeneration: 0,
    assetPath: "assets/clip.mp3",
    confirmCost: false,
  };
  const MP3_BYTES = Uint8Array.from([0xff, 0xfb, 0x90, 0x00, 0x00, 0x00, 0x00]);

  it("returns confirmation required without side effects when confirmCost is false", async () => {
    const readAsset = vi.fn();
    const { separateMusicStems } = await import("./music-service");
    const result = await separateMusicStems(STEM_REQUEST, {
      env: { ELEVENLABS_API_KEY: "test-key" },
      readAsset,
    });
    expect(result).toMatchObject({
      kind: "music-stem-separation-confirmation-required",
      requiresPaidOperation: true,
    });
    expect(readAsset).not.toHaveBeenCalled();
  });

  it("posts multipart with output_format query and collects stems from ZIP", async () => {
    const { buildStoreOnlyZip, MP3_FRAME_BYTES } = await import(
      "./music-stem-zip.test-helpers"
    );
    const zipBytes = buildStoreOnlyZip([
      { name: "vocals.mp3", data: MP3_FRAME_BYTES },
      { name: "drums.mp3", data: MP3_FRAME_BYTES },
    ]);
    const fetchMusic = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      expect(url).toContain("output_format=mp3_44100_128");
      expect(init?.method).toBe("POST");
      const formData = init?.body as FormData;
      const file = formData.get("file") as File;
      expect(file.name).toBe("clip.mp3");
      expect(file.type).toBe("audio/mpeg");
      return new Response(streamFromChunks([zipBytes]), {
        status: 200,
        headers: { "request-id": "provider-req-1" },
      });
    });
    const { separateMusicStems } = await import("./music-service");
    const result = await separateMusicStems(
      { ...STEM_REQUEST, confirmCost: true },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic as typeof fetch,
        readAsset: async () => MP3_BYTES,
      },
    );
    if ("kind" in result) {
      throw new Error("expected stem separation success");
    }
    expect(result.stems).toHaveLength(2);
    expect(result.metadata.providerRequestId).toBe("provider-req-1");
    expect(result.metadata.generationMode).toBe("stemSeparation");
  });

  it("retries only 429 responses for paid stem separation", async () => {
    const { buildStoreOnlyZip, MP3_FRAME_BYTES } = await import(
      "./music-stem-zip.test-helpers"
    );
    const zipBytes = buildStoreOnlyZip([
      { name: "vocals.mp3", data: MP3_FRAME_BYTES },
    ]);
    let attempts = 0;
    const fetchMusic = vi.fn(async () => {
      attempts += 1;
      if (attempts === 1) {
        return musicErrorResponse(429, { detail: "rate limited" }, { "retry-after": "0" });
      }
      return new Response(streamFromChunks([zipBytes]), { status: 200 });
    });
    const { separateMusicStems } = await import("./music-service");
    await separateMusicStems(
      { ...STEM_REQUEST, confirmCost: true },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic as typeof fetch,
        readAsset: async () => MP3_BYTES,
        sleep: async () => {},
      },
    );
    expect(attempts).toBe(2);
  });
});

describe("selected finetune injection", () => {
  it("includes finetune fields in detailed stream requests and metadata", async () => {
    const audio = new Uint8Array([1, 2, 3, 4]);
    const fetchMusic = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect(body).toMatchObject({
        prompt: "Warm pad",
        finetune_id: "ft_123",
        finetune_strength: 0.7,
      });
      return detailedMusicStreamResponse(audio);
    });

    const result = await composeMusicWithDetailedStream(
      {
        prompt: "Warm pad",
        music_length_ms: 5000,
        force_instrumental: true,
      },
      {
        clientRequestId: REQUEST_ID,
        generationMode: "prompt",
        providerPrompt: "Warm pad",
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic as typeof fetch,
        selectedFinetune: {
          finetuneId: "ft_123",
          strength: 0.7,
        },
      },
      Date.now() + calculateComposeTimeoutMs(5000),
    );

    expect(result.metadata).toMatchObject({
      finetuneId: "ft_123",
      finetuneStrength: 0.7,
    });
  });

  it("leaves generation unchanged when no profile is selected", async () => {
    const audio = new Uint8Array([1, 2, 3, 4]);
    const fetchMusic = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect(body.finetune_id).toBeUndefined();
      expect(body.finetune_strength).toBeUndefined();
      return detailedMusicStreamResponse(audio);
    });

    await composeMusicWithDetailedStream(
      {
        prompt: "Warm pad",
        music_length_ms: 5000,
        force_instrumental: true,
      },
      {
        clientRequestId: REQUEST_ID,
        generationMode: "prompt",
        providerPrompt: "Warm pad",
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic as typeof fetch,
        selectedFinetune: null,
      },
      Date.now() + calculateComposeTimeoutMs(5000),
    );
  });

  const SELECTED_FINETUNE = {
    finetuneId: "ft_123",
    strength: 0.65,
  };

  it("includes finetune fields in raw prompt compose requests and metadata", async () => {
    const fetchMusic = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect(body).toMatchObject({
        prompt: "Warm lo-fi beat",
        finetune_id: "ft_123",
        finetune_strength: 0.65,
      });
      return musicResponse([Uint8Array.from([9, 8, 7])]);
    });

    const result = await generateMusicDetailed(
      {
        prompt: "Warm lo-fi beat",
        musicLengthMs: 10_000,
        projectGeneration: 0,
        requestId: REQUEST_ID,
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic as typeof fetch,
        selectedFinetune: SELECTED_FINETUNE,
      },
    );

    expect(result.metadata).toMatchObject({
      finetuneId: "ft_123",
      finetuneStrength: 0.65,
    });
    expect(fetchMusic).toHaveBeenCalledOnce();
  });

  it("includes finetune fields in composition-plan compose requests and metadata", async () => {
    const plan = createGenerationCompositionPlan([
      {
        text: "[Intro] Warm pad",
        durationMs: 5000,
        positiveStyles: ["ambient"],
        negativeStyles: ["harsh"],
      },
    ]);
    const fetchMusic = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect(body).toMatchObject({
        finetune_id: "ft_123",
        finetune_strength: 0.65,
      });
      expect(body.composition_plan).toBeDefined();
      expect(body.prompt).toBeUndefined();
      return musicResponse([Uint8Array.from([1])]);
    });

    const result = await generateMusicDetailed(
      {
        compositionPlan: plan,
        projectGeneration: 0,
        requestId: REQUEST_ID,
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic as typeof fetch,
        selectedFinetune: SELECTED_FINETUNE,
      },
    );

    expect(result.metadata).toMatchObject({
      finetuneId: "ft_123",
      finetuneStrength: 0.65,
    });
  });

  it("includes finetune fields in inpaint compose requests", async () => {
    const MP3_BYTES = Uint8Array.from([0xff, 0xfb, 0x90, 0x00, 0x00, 0x00, 0x00]);
    const fetchMusic = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/upload")) {
        return new Response(JSON.stringify({ song_id: "uploaded-song" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      const body = JSON.parse(String(init?.body));
      expect(body).toMatchObject({
        finetune_id: "ft_123",
        finetune_strength: 0.65,
        store_for_inpainting: true,
      });
      return new Response(streamFromChunks([Uint8Array.from([9, 8, 7])]), {
        status: 200,
        headers: { "song-id": "new-song" },
      });
    });

    await inpaintMusic(
      {
        requestId: REQUEST_ID,
        projectGeneration: 0,
        assetPath: "assets/clip.mp3",
        sourceWindowMs: { startMs: 0, endMs: 10_000 },
        replaceRangeMs: { startMs: 3_000, endMs: 6_000 },
        replacement: {
          text: "[Edit] Warmer tone",
          positiveStyles: ["warm"],
          negativeStyles: [],
        },
        confirmUploadCost: true,
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        uploadCache: createMusicUploadCache(),
        fetch: fetchMusic as typeof fetch,
        readAsset: async () => MP3_BYTES,
        selectedFinetune: SELECTED_FINETUNE,
      },
    );
  });

  it("includes finetune fields in reference conditioning compose requests", async () => {
    const MP3_BYTES = Uint8Array.from([0xff, 0xfb, 0x90, 0x00, 0x00, 0x00, 0x00]);
    const fetchMusic = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/upload")) {
        return new Response(JSON.stringify({ song_id: "uploaded-song" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      const body = JSON.parse(String(init?.body));
      expect(body).toMatchObject({
        finetune_id: "ft_123",
        finetune_strength: 0.65,
      });
      return new Response(streamFromChunks([Uint8Array.from([9, 8, 7])]), {
        status: 200,
        headers: { "song-id": "new-song" },
      });
    });

    await generateMusicWithReference(
      {
        requestId: REQUEST_ID,
        projectGeneration: 0,
        assetPath: "assets/clip.mp3",
        referenceRangeMs: { startMs: 1_000, endMs: 5_000 },
        outputDurationMs: 8_000,
        generation: {
          text: "[Layer] Driving drums",
          positiveStyles: ["driving"],
          negativeStyles: [],
        },
        conditionStrength: "high",
        confirmUploadCost: true,
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        uploadCache: createMusicUploadCache(),
        fetch: fetchMusic as typeof fetch,
        readAsset: async () => MP3_BYTES,
        selectedFinetune: SELECTED_FINETUNE,
      },
    );
  });

  it("does not inject finetune fields into plan draft requests", async () => {
    const fetchMusic = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(
        JSON.stringify({
          chunks: [
            {
              text: "Intro with soft pads",
              duration_ms: 5000,
              positive_styles: ["ambient"],
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    await draftCompositionPlan(
      {
        prompt: "Ambient electronic track",
        musicLengthMs: 5000,
        projectGeneration: 0,
        requestId: REQUEST_ID,
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic as typeof fetch,
        selectedFinetune: SELECTED_FINETUNE,
      },
    );

    const body = JSON.parse(String(fetchMusic.mock.calls[0]?.[1]?.body));
    expect(body.finetune_id).toBeUndefined();
    expect(body.finetune_strength).toBeUndefined();
  });

  it("does not inject finetune fields into stem separation requests", async () => {
    const { buildStoreOnlyZip, MP3_FRAME_BYTES } = await import(
      "./music-stem-zip.test-helpers"
    );
    const zipBytes = buildStoreOnlyZip([
      { name: "vocals.mp3", data: MP3_FRAME_BYTES },
    ]);
    const MP3_BYTES = Uint8Array.from([0xff, 0xfb, 0x90, 0x00, 0x00, 0x00, 0x00]);
    const fetchMusic = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.body).toBeInstanceOf(FormData);
      return new Response(streamFromChunks([zipBytes]), { status: 200 });
    });
    const { separateMusicStems } = await import("./music-service");
    await separateMusicStems(
      {
        requestId: REQUEST_ID,
        projectGeneration: 0,
        assetPath: "assets/clip.mp3",
        confirmCost: true,
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic as typeof fetch,
        readAsset: async () => MP3_BYTES,
        selectedFinetune: SELECTED_FINETUNE,
      },
    );
    expect(fetchMusic).toHaveBeenCalledOnce();
  });
});

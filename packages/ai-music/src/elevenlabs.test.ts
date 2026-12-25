import { createGenerationCompositionPlan } from "@composer/song/composition-plan";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  draftElevenLabsPlan,
  generateElevenLabsMusic,
  readElevenLabsBytes,
  uploadElevenLabsSong,
  type ElevenLabsGenerateInput,
} from "./elevenlabs";
import { encodeSseFrame } from "./elevenlabs-stream.test-helpers";
import { MusicCancelledError, MusicGenerationError, MusicNotConfiguredError } from "./errors";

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

describe("readElevenLabsBytes", () => {
  const read = (
    body: ReadableStream<Uint8Array>,
    options: Partial<Parameters<typeof readElevenLabsBytes>[1]> = {},
  ) =>
    readElevenLabsBytes(new Response(body), {
      maxBytes: 5,
      signal: new AbortController().signal,
      ...options,
    });

  it("joins the chunks, up to the limit", async () => {
    const chunks = [Uint8Array.from([1, 2]), Uint8Array.from([3, 4, 5])];
    await expect(read(streamFromChunks(chunks))).resolves.toEqual(Uint8Array.from([1, 2, 3, 4, 5]));
    await expect(read(streamFromChunks(chunks), { maxBytes: 4 })).rejects.toThrow(/more than/);
  });

  it("rejects an empty response", async () => {
    await expect(read(streamFromChunks([]))).rejects.toThrow(/empty response/);
  });

  it("tells a timeout from being cancelled while it waits", async () => {
    const stalled = () => new ReadableStream<Uint8Array>({ pull: () => new Promise(() => {}) });
    const timeout = new AbortController();
    const timedOut = expect(read(stalled(), { signal: timeout.signal })).rejects.toThrow(/timed out/);
    timeout.abort();
    await timedOut;

    const cancel = new AbortController();
    const cancelled = expect(
      read(stalled(), { signal: cancel.signal, externalSignal: cancel.signal }),
    ).rejects.toBeInstanceOf(MusicCancelledError);
    cancel.abort();
    await cancelled;
  });
});

async function generateAudio(
  ...args: Parameters<typeof generateElevenLabsMusic>
): Promise<Uint8Array> {
  return (await generateElevenLabsMusic(...args)).audio;
}

describe("generateElevenLabsMusic requests", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("throws when the API key is missing", async () => {
    await expect(
      generateAudio(
        {
          prompt: "Ambient pads",
          musicLengthMs: 5000,
        requestId: REQUEST_ID,
        },
        { apiKey: "   " },
      ),
    ).rejects.toBeInstanceOf(MusicNotConfiguredError);
  });

  it("sends the prompt with the API key", async () => {
    const fetchMusic = vi.fn().mockResolvedValue(
      detailedMusicStreamResponse(Uint8Array.from([9, 8, 7])),
    );

    const data = await generateAudio(
      {
        prompt: "Warm lo-fi beat",
        musicLengthMs: 10000,
      requestId: REQUEST_ID,
      },
      {
        apiKey: "test-key",
        fetch: fetchMusic as typeof fetch,
      },
    );

    expect(fetchMusic).toHaveBeenCalledOnce();
    const [url, options] = fetchMusic.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(DETAILED_STREAM_URL);
    expect(options).toMatchObject({
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "xi-api-key": "test-key",
      },
    });
    const requestBody = JSON.parse(String(options.body)) as Record<string, unknown>;
    expect(requestBody).toMatchObject({
      prompt: "Warm lo-fi beat",
      music_length_ms: 10000,
      model_id: "music_v2_5",
      force_instrumental: true,
    });
    expect(requestBody).not.toHaveProperty("composition_plan");
    expect(data).toEqual(Uint8Array.from([9, 8, 7]));
  });

  it("returns bounded provider metadata and client request id", async () => {
    const fetchMusic = vi.fn().mockResolvedValue(
      detailedMusicStreamResponse(Uint8Array.from([9, 8, 7]), [], 200, {
        "request-id": "req-123",
        "x-trace-id": "trace-456",
        "song-id": "song-789",
        authorization: "Bearer secret",
      }),
    );

    const result = await generateElevenLabsMusic(
      {
        prompt: "Warm lo-fi beat",
        musicLengthMs: 10000,
        requestId: REQUEST_ID,
      },
      {
        apiKey: "test-key",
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
      detailedMusicStreamResponse(Uint8Array.from([1])),
    );

    const result = await generateElevenLabsMusic(
      {
        compositionPlan: plan,
        requestId: REQUEST_ID,
      },
      {
        apiKey: "test-key",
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

  it.each([
    [undefined, undefined, true],
    ["Turn it up", undefined, false],
    ["Turn it up", true, true],
  ])("sings when it gets lyrics (%s, instrumental: %s)", async (lyrics, forceInstrumental, sent) => {
    const fetchMusic = vi
      .fn<typeof fetch>()
      .mockResolvedValue(detailedMusicStreamResponse(Uint8Array.from([1])));
    await generateAudio(
      { prompt: "Indie pop", musicLengthMs: 5000, requestId: REQUEST_ID, lyrics, forceInstrumental },
      { apiKey: "test-key", fetch: fetchMusic },
    );
    expect(JSON.parse(String(fetchMusic.mock.calls[0][1]?.body))).toMatchObject({
      force_instrumental: sent,
    });
  });

  it("sends force_instrumental false when forceInstrumental is false", async () => {
    const fetchMusic = vi.fn().mockResolvedValue(
      detailedMusicStreamResponse(Uint8Array.from([1])),
    );

    await generateAudio(
      {
        prompt: "Vocal hook",
        musicLengthMs: 5000,
        requestId: REQUEST_ID,
        forceInstrumental: false,
      },
      {
        apiKey: "test-key",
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
      generateAudio(
        {
          prompt: "A song like The Beatles",
          musicLengthMs: 8000,
        requestId: REQUEST_ID,
        },
        {
          apiKey: "test-key",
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
      generateAudio(
        {
          prompt: "Copy a famous funk band",
          musicLengthMs: 8000,
        requestId: REQUEST_ID,
        },
        {
          apiKey: "test-key",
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
      generateAudio(
        {
          prompt: "Invalid prompt",
          musicLengthMs: 8000,
        requestId: REQUEST_ID,
        },
        {
          apiKey: "test-key",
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
      .mockResolvedValue(detailedMusicStreamResponse(Uint8Array.from([1])));

    const sleep = vi.fn().mockResolvedValue(undefined);
    const data = await generateAudio(
      {
        prompt: "Driving techno",
        musicLengthMs: 8000,
        requestId: REQUEST_ID,
      },
      {
        apiKey: "test-key",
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
        detailedMusicStreamResponse(Uint8Array.from([1]), [], 200, {
          "request-id": "req-success",
          "x-trace-id": "trace-success",
          "song-id": "song-success",
        }),
      );

    const sleep = vi.fn().mockResolvedValue(undefined);
    const result = await generateElevenLabsMusic(
      {
        prompt: "Driving techno",
        musicLengthMs: 8000,
        requestId: REQUEST_ID,
      },
      {
        apiKey: "test-key",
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
      generateAudio(
        {
          prompt: "Driving techno",
          musicLengthMs: 8000,
          requestId: REQUEST_ID,
        },
        {
          apiKey: "test-key",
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
      generateAudio(
        {
          prompt: "Driving techno",
          musicLengthMs: 8000,
          requestId: REQUEST_ID,
        },
        {
          apiKey: "test-key",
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
      generateAudio(
        {
          prompt: "Driving techno",
          musicLengthMs: 8000,
          requestId: REQUEST_ID,
        },
        {
          apiKey: "test-key",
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
      generateAudio(
        {
          prompt: "Beatles-style intro",
          musicLengthMs: 8000,
          requestId: REQUEST_ID,
        },
        {
          apiKey: "test-key",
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
      generateAudio(
        {
          prompt: "Driving techno",
          musicLengthMs: 8000,
          requestId: REQUEST_ID,
        },
        {
          apiKey: "test-key",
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
        { "retry-after": "45" },
      );
    });
    const sleep = vi.fn(async (ms) => {
      nowMs += ms;
    });

    await expect(
      generateAudio(
        {
          prompt: "Driving techno",
          musicLengthMs: 8000,
          requestId: REQUEST_ID,
        },
        {
          apiKey: "test-key",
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
      generateAudio(
        {
          prompt: "Beatles-style beat",
          musicLengthMs: 8000,
          requestId: REQUEST_ID,
        },
        {
          apiKey: "test-key",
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

      const promise = generateAudio(
        {
          prompt: "Beatles-style beat",
          musicLengthMs: 8000,
          requestId: REQUEST_ID,
        },
        {
          apiKey: "test-key",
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

    const promise = generateAudio(
      {
        prompt: "Beatles-style beat",
        musicLengthMs: 8000,
        requestId: REQUEST_ID,
      },
      {
        apiKey: "test-key",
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
      generateAudio(
        {
          prompt: "Beatles-style intro",
          musicLengthMs: 8000,
          requestId: REQUEST_ID,
        },
        {
          apiKey: "test-key",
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
      .mockResolvedValue(detailedMusicStreamResponse(Uint8Array.from([1])));
    const sleep = vi.fn();

    const data = await generateAudio(
      {
        prompt: "Driving techno",
        musicLengthMs: 8000,
        requestId: REQUEST_ID,
      },
      {
        apiKey: "test-key",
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
      generateAudio(
        {
          prompt: "Driving techno",
          musicLengthMs: 8000,
          requestId: REQUEST_ID,
        },
        {
          apiKey: "test-key",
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
      detailedMusicStreamResponse(Uint8Array.from([4, 5, 6])),
    );

    const data = await generateAudio(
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
        requestId: REQUEST_ID,
      },
      {
        apiKey: "test-key",
        fetch: fetchMusic as typeof fetch,
      },
    );

    expect(fetchMusic).toHaveBeenCalledOnce();
    const [, options] = fetchMusic.mock.calls[0] as [string, RequestInit];
    const requestBody = JSON.parse(String(options.body)) as Record<string, unknown>;
    expect(requestBody).toMatchObject({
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
      generateAudio(
        {
          prompt: "Warm pads",
          musicLengthMs: 5000,
          requestId: REQUEST_ID,
        },
        {
          apiKey: "test-key",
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
      detailedMusicStreamResponse(Uint8Array.from([1, 2, 3])),
    );

    const promise = generateAudio(
      {
        prompt: "Warm pads",
        musicLengthMs: 5000,
        requestId: REQUEST_ID,
      },
      {
        apiKey: "test-key",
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
      detailedMusicStreamResponse(Uint8Array.from([1, 2, 3])),
    );

    const promise = generateAudio(
      {
        prompt: "Warm pads",
        musicLengthMs: 5000,
        requestId: REQUEST_ID,
      },
      {
        apiKey: "test-key",
        fetch: fetchMusic as typeof fetch,
        signal: controller.signal,
      },
    );

    queueMicrotask(() => controller.abort());
    await expect(promise).rejects.toBeInstanceOf(MusicCancelledError);
  });
});

describe("generateElevenLabsMusic", () => {
  async function requestBodyFor(request: object) {
    const fetchMusic = vi.fn().mockResolvedValue(
      detailedMusicStreamResponse(Uint8Array.from([9, 8, 7])),
    );
    const result = await generateElevenLabsMusic(
      { requestId: REQUEST_ID, ...request } as ElevenLabsGenerateInput,
      { apiKey: "test-key", fetch: fetchMusic as typeof fetch },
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

describe("generateElevenLabsMusic stream", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("calls the detailed stream endpoint with timestamp and waveform flags", async () => {
    const fetchMusic = vi.fn().mockResolvedValue(
      detailedMusicStreamResponse(Uint8Array.from([9, 8, 7])),
    );

    const result = await generateElevenLabsMusic(
        { requestId: REQUEST_ID, prompt: "Warm lo-fi beat", musicLengthMs: 10000 },
      {
        apiKey: "test-key",
        fetch: fetchMusic as typeof fetch,
      },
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
      store_for_inpainting: true,
    });
    expect(result.audio).toEqual(Uint8Array.from([9, 8, 7]));
  });

  it("ends detailed stream progress at finalizing before IPC import", async () => {
    const onProgress = vi.fn();
    const fetchMusic = vi.fn().mockResolvedValue(
      detailedMusicStreamResponse(Uint8Array.from([9, 8, 7])),
    );

    await generateElevenLabsMusic(
        { requestId: REQUEST_ID, prompt: "Warm lo-fi beat", musicLengthMs: 10000 },
      {
        apiKey: "test-key",
        fetch: fetchMusic as typeof fetch,
        onProgress,
      },
    );

    const phases = onProgress.mock.calls.map(([phase]) => phase);
    expect(phases.at(-1)).toBe("finalizing");
    expect(onProgress).toHaveBeenLastCalledWith("finalizing", {
      audioChunkCount: 1,
      decodedAudioBytes: 3,
    });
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
      generateElevenLabsMusic(
        { requestId: REQUEST_ID, prompt: "Warm lo-fi beat", musicLengthMs: 10000 },
        {
          apiKey: "test-key",
          fetch: malformedFetch,
        },
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: "ElevenLabs returned malformed stream metadata.",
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
      generateElevenLabsMusic(
        { requestId: REQUEST_ID, prompt: "Warm lo-fi beat", musicLengthMs: 10000 },
        {
          apiKey: apiKey,
          fetch: fetchMusic as typeof fetch,
        },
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
      generateElevenLabsMusic(
        { requestId: REQUEST_ID, prompt: "Warm lo-fi beat", musicLengthMs: 10000 },
        {
          apiKey: "test-key",
          fetch: fetchMusic as typeof fetch,
        },
      ),
    ).rejects.toBeInstanceOf(MusicGenerationError);
    expect(fetchMusic).toHaveBeenCalledOnce();
  });

  it("throws MusicCancelledError when detailed stream fetch is aborted via deps signal", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchMusic = vi.fn();

    await expect(
      generateElevenLabsMusic(
        { requestId: REQUEST_ID, prompt: "Warm lo-fi beat", musicLengthMs: 10000 },
        {
          apiKey: "test-key",
          fetch: fetchMusic as typeof fetch,
          signal: controller.signal,
        },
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

    const result = await generateElevenLabsMusic(
        { requestId: REQUEST_ID, prompt: "Warm lo-fi beat", musicLengthMs: 10000 },
      {
        apiKey: "test-key",
        fetch: fetchMusic as typeof fetch,
        onProgress,
      },
    );

    expect(result.audio).toEqual(Uint8Array.from([7, 8]));
    expect(result.streamMetrics).toEqual({
      audioChunkCount: expect.any(Number),
      decodedAudioBytes: expect.any(Number),
    });
    expect(onProgress).not.toHaveBeenCalledWith("complete", expect.anything());
  });
});

describe("draftElevenLabsPlan", () => {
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

    const plan = await draftElevenLabsPlan(
      {
        prompt: "Ambient electronic track",
        musicLengthMs: 13000,
      },
      {
        apiKey: "test-key",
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
      draftElevenLabsPlan(
        {
          prompt: "Ambient pads",
          musicLengthMs: 5000,
        },
        { apiKey: "   " },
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
      draftElevenLabsPlan(
        {
          prompt: "Ambient pads",
          musicLengthMs: 5000,
        },
        {
          apiKey: "test-key",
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
      draftElevenLabsPlan(
        {
          prompt: "Ambient pads",
          musicLengthMs: 5000,
        },
        {
          apiKey: "test-key",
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

      const promise = draftElevenLabsPlan(
        {
          prompt: "Ambient pads",
          musicLengthMs: 5000,
        },
        {
          apiKey: "test-key",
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

    const promise = draftElevenLabsPlan(
      {
        prompt: "Ambient pads",
        musicLengthMs: 5000,
      },
      {
        apiKey: "test-key",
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

    const plan = await draftElevenLabsPlan(
      {
        prompt: "Ambient pads",
        musicLengthMs: 5000,
      },
      {
        apiKey: "test-key",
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

    const plan = await draftElevenLabsPlan(
      {
        prompt: "Ambient pads",
        musicLengthMs: 5000,
      },
      {
        apiKey: "test-key",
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
      draftElevenLabsPlan(
        {
          prompt: "Ambient pads",
          musicLengthMs: 5000,
        },
        {
          apiKey: "test-key",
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

    await draftElevenLabsPlan(
      {
        prompt: "Make the intro brighter",
        musicLengthMs: 5000,
        sourceCompositionPlan: {
          chunks: sourcePlan.chunks.filter((chunk) => chunk.kind === "generation"),
        },
      },
      {
        apiKey: "test-key",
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

describe("uploadElevenLabsSong", () => {
  const upload = (response: Response) => {
    const fetchMusic = vi.fn<typeof fetch>(async () => response);
    const song = uploadElevenLabsSong(
      { bytes: Uint8Array.from([1, 2, 3]), mimeType: "audio/wav", filename: "loop.wav" },
      { apiKey: "test-key", fetch: fetchMusic },
    );
    return { song, fetchMusic };
  };

  it("sends the file and returns its song ID", async () => {
    const { song, fetchMusic } = upload(Response.json({ song_id: " song-1 " }));
    await expect(song).resolves.toBe("song-1");
    const [url, init] = fetchMusic.mock.calls[0];
    expect(url).toBe("https://api.elevenlabs.io/v1/music/upload");
    const file = (init?.body as FormData).get("file") as File;
    expect([file.name, file.type, file.size]).toEqual(["loop.wav", "audio/wav", 3]);
  });

  it("also finds the song ID in the headers", async () => {
    const response = Response.json({}, { headers: { "song-id": "song-2" } });
    await expect(upload(response).song).resolves.toBe("song-2");
  });

  it("explains an answer that it can't use", async () => {
    await expect(upload(Response.json({})).song).rejects.toThrow(/did not return a song ID/);
    await expect(upload(new Response("<html>")).song).rejects.toThrow(/invalid response/);
  });
});

describe("finetunes", () => {
  const SELECTED_FINETUNE = {
    finetuneId: "ft_123",
    strength: 0.65,
  };

  it("includes finetune fields in detailed stream requests and metadata", async () => {
    const audio = new Uint8Array([1, 2, 3, 4]);
    const fetchMusic = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect(body).toMatchObject({
        prompt: "Warm pad",
        finetune_id: "ft_123",
        finetune_strength: 0.7,
      });
      return detailedMusicStreamResponse(audio);
    });

    const result = await generateElevenLabsMusic(
        { requestId: REQUEST_ID, prompt: "Warm pad", musicLengthMs: 5000 },
      {
        apiKey: "test-key",
        fetch: fetchMusic as typeof fetch,
        finetune: {
          finetuneId: "ft_123",
          strength: 0.7,
        },
      },
    );

    expect(result.metadata).toMatchObject({
      finetuneId: "ft_123",
      finetuneStrength: 0.7,
    });
  });

  it("leaves generation unchanged when no profile is selected", async () => {
    const audio = new Uint8Array([1, 2, 3, 4]);
    const fetchMusic = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect(body.finetune_id).toBeUndefined();
      expect(body.finetune_strength).toBeUndefined();
      return detailedMusicStreamResponse(audio);
    });

    await generateElevenLabsMusic(
        { requestId: REQUEST_ID, prompt: "Warm pad", musicLengthMs: 5000 },
      {
        apiKey: "test-key",
        fetch: fetchMusic as typeof fetch,
        finetune: null,
      },
    );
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
    const fetchMusic = vi.fn(async (_input: string | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect(body).toMatchObject({
        finetune_id: "ft_123",
        finetune_strength: 0.65,
      });
      expect(body.composition_plan).toBeDefined();
      expect(body.prompt).toBeUndefined();
      return detailedMusicStreamResponse(Uint8Array.from([1]));
    });

    const result = await generateElevenLabsMusic(
      {
        compositionPlan: plan,
        requestId: REQUEST_ID,
      },
      {
        apiKey: "test-key",
        fetch: fetchMusic as typeof fetch,
        finetune: SELECTED_FINETUNE,
      },
    );

    expect(result.metadata).toMatchObject({
      finetuneId: "ft_123",
      finetuneStrength: 0.65,
    });
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_IMPORT_FILE_BYTES } from "@composer/desktop/shared/import-limits";
import {
  collectMusicStream,
  generateMusic,
  MusicGenerationError,
  MusicNotConfiguredError,
  normalizeMusicProviderError,
} from "./music-service";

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
    expect(JSON.parse(String(options.body))).toEqual({
      prompt: "Warm lo-fi beat",
      music_length_ms: 10000,
      model_id: "music_v2",
      force_instrumental: true,
    });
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
        forceInstrumental: false,
      },
      {
        env: { ELEVENLABS_API_KEY: "test-key" },
        fetch: fetchMusic,
      },
    );

    const [, options] = fetchMusic.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(options.body))).toMatchObject({
      force_instrumental: false,
    });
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

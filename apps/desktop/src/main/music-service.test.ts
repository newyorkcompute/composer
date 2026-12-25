import { describe, expect, it, vi } from "vitest";
import { MusicCancelledError } from "@composer/ai-music/errors";
import {
  generateMusicWithReference,
  extendMusic,
  inpaintMusic,
} from "./music-service";
import { createMusicUploadCache } from "./music-upload-cache";
import { StaleImportError } from "./project-service";
import { STALE_PROJECT_GENERATION_MESSAGE } from "./music-local-errors";

vi.mock("electron", () => ({}));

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
      apiKey: "test-key",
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

  it("uploads again for another ElevenLabs account", async () => {
    let uploads = 0;
    const fetchMusic = mockInpaintFetch({
      upload: () => {
        uploads += 1;
        return new Response(JSON.stringify({ song_id: `song-${uploads}` }));
      },
      compose: () =>
        new Response(streamFromChunks([Uint8Array.from([1])]), {
          headers: { "song-id": "new-song" },
        }),
    });
    const uploadCache = createMusicUploadCache();
    for (const key of ["key-a", "key-a", "key-b"]) {
      await inpaintMusic(
        { ...INPAINT_REQUEST, confirmUploadCost: true },
        inpaintDeps({
          apiKey: key,
          fetch: fetchMusic as typeof fetch,
          uploadCache,
          readAsset: async () => MP3_BYTES,
        }),
      );
    }
    expect(uploads).toBe(2);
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
      apiKey: "test-key",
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
      apiKey: "test-key",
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
        apiKey: "test-key",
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

  it("explains when the file's contents don't match its name", async () => {
    const fetchMusic = vi.fn();
    const { separateMusicStems } = await import("./music-service");
    await expect(
      separateMusicStems(
        { ...STEM_REQUEST, confirmCost: true },
        {
          apiKey: "test-key",
          fetch: fetchMusic as typeof fetch,
          readAsset: async () => new TextEncoder().encode("RIFF0000WAVEfmt "),
        },
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: expect.stringMatching(/does not match file contents/),
    });
    expect(fetchMusic).not.toHaveBeenCalled();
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
        apiKey: "test-key",
        fetch: fetchMusic as typeof fetch,
        readAsset: async () => MP3_BYTES,
        sleep: async () => {},
      },
    );
    expect(attempts).toBe(2);
  });
});

describe("selected finetune injection", () => {
  const SELECTED_FINETUNE = {
    finetuneId: "ft_123",
    strength: 0.65,
  };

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
        apiKey: "test-key",
        uploadCache: createMusicUploadCache(),
        fetch: fetchMusic as typeof fetch,
        readAsset: async () => MP3_BYTES,
        finetune: SELECTED_FINETUNE,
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
        apiKey: "test-key",
        uploadCache: createMusicUploadCache(),
        fetch: fetchMusic as typeof fetch,
        readAsset: async () => MP3_BYTES,
        finetune: SELECTED_FINETUNE,
      },
    );
  });
});

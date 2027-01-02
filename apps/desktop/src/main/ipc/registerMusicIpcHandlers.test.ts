import { beforeEach, describe, expect, it, vi } from "vitest";
import { MusicCancelledError, MusicGenerationError } from "@composer/ai-music/errors";
import { createGenerationCompositionPlan } from "@composer/song/composition-plan";
import { IPC_CHANNELS } from "../../shared/ipc";
import { MusicRequestRegistry } from "../music-request-registry";
import { StaleImportError } from "../project-service";
import { musicStemSeparationSuccessSchema } from "../../shared/music-stem-separation-schema";
import { fakeProjectWindow, handlers } from "../../test/ipc-handlers";

vi.mock("electron", async () => ({
  ipcMain: (await import("../../test/ipc-handlers")).ipcMain,
}));

const trustedWindow = vi.fn();
const sendToWindow = vi.fn();
const importAudioFromBytes = vi.fn();
const deleteStagedAsset = vi.fn();
const resolveApiKey = vi.fn();
const resolveForGeneration = vi.fn();
const generateElevenLabsMusic = vi.fn();
const draftElevenLabsPlan = vi.fn();
const inpaintMusic = vi.fn();
const separateMusicStems = vi.fn();
const generateMusicWithReference = vi.fn();
const listen = vi.fn();
const keep = vi.fn();
const readStemModel = vi.fn();
const downloadStemModel = vi.fn();
const withProjectFolder = (task: (directory: string) => Promise<void>) => task("/project");
const progressEmit = vi.fn();
const progressRelease = vi.fn();

vi.mock("../music-progress-emitter", () => ({
  createMusicProgressEmitter: vi.fn(() => ({
    emit: progressEmit,
    complete: vi.fn(),
    release: progressRelease,
  })),
}));

vi.mock("@composer/ai-music/elevenlabs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@composer/ai-music/elevenlabs")>()),
  generateElevenLabsMusic,
  draftElevenLabsPlan,
}));

vi.mock("../music-service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../music-service")>();
  return {
    ...actual,
    inpaintMusic,
    separateMusicStems,
    generateMusicWithReference,
  };
});

const REQUEST_ID = "00000000-0000-4000-8000-000000000001";
const GENERATE_INPUT = {
  prompt: "Warm pads",
  musicLengthMs: 5000,
  projectGeneration: 2,
  requestId: REQUEST_ID,
};
const IMPORTED_AUDIO = {
  name: "clip.mp3",
  assetPath: "assets/generated.mp3",
  url: "composer-asset://generated.mp3",
};
const INPAINT_INPUT = {
  requestId: REQUEST_ID,
  projectGeneration: 2,
  assetPath: "assets/clip.mp3",
  sourceWindowMs: { startMs: 2_000, endMs: 10_000 },
  replaceRangeMs: { startMs: 4_000, endMs: 8_000 },
  replacement: {
    text: "[Edit] Warmer tone",
    positiveStyles: ["warm"],
    negativeStyles: [] as string[],
  },
  providerSongId: "stored-song",
};

async function registerHandlers(registry: MusicRequestRegistry, activeProviderId: "elevenlabs" | "lyria" = "elevenlabs") {
  keep.mockReset();
  keep.mockResolvedValue(undefined);
  const { registerMusicIpcHandlers } = await import("./registerMusicIpcHandlers");
  const { MusicProviderRegistry } = await import("../music-providers");
  const noKey = { getStatus: async () => ({ configured: false }) };
  const hasKey = { getStatus: async () => ({ configured: true }), resolveApiKey };
  const { window } = fakeProjectWindow(
    {
      projectService: { importAudioFromBytes, deleteStagedAsset, withProjectFolder },
      musicProviders: new MusicProviderRegistry({
        elevenLabsSettings: hasKey as never,
        geminiSettings: (activeProviderId === "lyria" ? hasKey : noKey) as never,
        aceMusicSettings: noKey as never,
        murekaSettings: noKey as never,
        codex: noKey as never,
        finetuneSelection: { resolveForGeneration } as never,
        selection: { get: async () => activeProviderId, set: vi.fn() },
      }),
      audioListening: { listen },
    },
    { send: sendToWindow },
  );
  trustedWindow.mockReturnValue(window);
  registerMusicIpcHandlers(
    trustedWindow,
    { keep },
    { read: readStemModel, isSaved: vi.fn(), download: downloadStemModel },
    registry,
  );
}

describe("registerMusicIpcHandlers", () => {
  let registry: MusicRequestRegistry;

  it("tells the window about each new percent of the stem model, and stops on cancel", async () => {
    sendToWindow.mockReset();
    downloadStemModel.mockImplementationOnce(
      (signal: AbortSignal, onProgress: (fraction: number) => void) =>
        new Promise((_resolve, reject) => {
          [0.101, 0.102, 0.11].forEach(onProgress);
          signal.addEventListener("abort", () => reject(new MusicCancelledError()));
        }),
    );
    const downloading = handlers.get(IPC_CHANNELS.musicStemModelDownload)!({}, REQUEST_ID);
    await handlers.get(IPC_CHANNELS.musicCancel)!({}, REQUEST_ID);
    await expect(downloading).rejects.toThrow(MusicCancelledError);
    expect(sendToWindow.mock.calls.map(([, fraction]) => fraction)).toEqual([0.101, 0.11]);
  });

  it("stops the download of the stem model on cancel, and reports a failed one", async () => {
    const load = () => handlers.get(IPC_CHANNELS.musicStemModelFile)!({}, { requestId: REQUEST_ID, index: 2 });
    readStemModel.mockImplementationOnce(
      (_index: number, signal: AbortSignal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(new MusicCancelledError()));
        }),
    );
    const loading = load();
    await handlers.get(IPC_CHANNELS.musicCancel)!({}, REQUEST_ID);
    await expect(loading).rejects.toThrow(MusicCancelledError);
    expect(readStemModel).toHaveBeenCalledWith(2, expect.any(AbortSignal));

    readStemModel.mockRejectedValueOnce(new MusicGenerationError("No internet"));
    await expect(load()).resolves.toMatchObject({ message: "No internet" });
  });

  beforeEach(async () => {
    handlers.clear();
    registry = new MusicRequestRegistry();
    trustedWindow.mockReset();
    importAudioFromBytes.mockReset();
    deleteStagedAsset.mockReset();
    resolveApiKey.mockReset();
    resolveForGeneration.mockReset();
    generateElevenLabsMusic.mockReset();
    draftElevenLabsPlan.mockReset();
    inpaintMusic.mockReset();
    progressEmit.mockReset();
    progressRelease.mockReset();
    resolveApiKey.mockResolvedValue("test-key");
    resolveForGeneration.mockResolvedValue(null);
    importAudioFromBytes.mockResolvedValue(IMPORTED_AUDIO);
    deleteStagedAsset.mockResolvedValue(undefined);
    generateElevenLabsMusic.mockResolvedValue({
      audio: new Uint8Array([1, 2, 3]),
      metadata: {
        clientRequestId: REQUEST_ID,
        generationMode: "prompt",
        providerPrompt: "Warm pads",
      },
      streamMetrics: {
        audioChunkCount: 2,
        decodedAudioBytes: 4096,
      },
    });
    draftElevenLabsPlan.mockResolvedValue({ chunks: [] });
    inpaintMusic.mockResolvedValue({
      audio: new Uint8Array([9, 8, 7]),
      metadata: {
        clientRequestId: REQUEST_ID,
        generationMode: "inpaint",
        providerSongId: "new-song",
        sourceProviderSongId: "stored-song",
        submittedCompositionPlan: createGenerationCompositionPlan([
          {
            text: "[Edit] Warmer tone",
            durationMs: 4000,
            positiveStyles: ["warm"],
            negativeStyles: [],
          },
        ]),
      },
    });

    await registerHandlers(registry);
  });

  it("lets a request name another service than the active one", async () => {
    await registerHandlers(registry, "lyria");
    await handlers.get(IPC_CHANNELS.musicGenerate)!({}, { ...GENERATE_INPUT, providerId: "elevenlabs" });
    expect(generateElevenLabsMusic).toHaveBeenCalledOnce();
  });

  it("tells the window that music is being made until it is here or has failed", async () => {
    const { musicRequests } = trustedWindow({} as never);
    const generate = () => handlers.get(IPC_CHANNELS.musicGenerate)!({}, GENERATE_INPUT);
    const making = generate();
    expect([...musicRequests]).toEqual([REQUEST_ID]);
    await making;
    expect(musicRequests.size).toBe(0);

    generateElevenLabsMusic.mockRejectedValueOnce(new Error("Lost"));
    await expect(generate()).rejects.toThrow("Lost");
    expect(musicRequests.size).toBe(0);
  });

  it("wires musicCancel to abort only the matching request id", async () => {
    const generateHandler = handlers.get(IPC_CHANNELS.musicGenerate);
    const cancelHandler = handlers.get(IPC_CHANNELS.musicCancel);
    expect(generateHandler).toBeTypeOf("function");
    expect(cancelHandler).toBeTypeOf("function");

    let capturedSignal: AbortSignal | undefined;
    let reachedCompose!: () => void;
    const composeReached = new Promise<void>((resolve) => {
      reachedCompose = resolve;
    });
    generateElevenLabsMusic.mockImplementation((_request, deps) =>
      new Promise((resolve, reject) => {
        const signal = deps?.signal;
        capturedSignal = signal;
        reachedCompose();
        if (!signal) {
          reject(new Error("missing signal"));
          return;
        }
        if (signal.aborted) {
          reject(new MusicCancelledError());
          return;
        }
        signal.addEventListener(
          "abort",
          () => {
            reject(new MusicCancelledError());
          },
          { once: true },
        );
        setTimeout(
          () =>
            resolve({
              audio: new Uint8Array([1]),
              metadata: {
                clientRequestId: REQUEST_ID,
                generationMode: "prompt",
                providerPrompt: "Warm pads",
              },
            }),
          50,
        );
      }),
    );

    const generatePromise = generateHandler?.({}, GENERATE_INPUT);
    await composeReached;

    await cancelHandler?.({}, REQUEST_ID);
    expect(capturedSignal?.aborted).toBe(true);

    await expect(generatePromise).rejects.toThrow(/cancelled/i);
    expect(importAudioFromBytes).not.toHaveBeenCalled();
  });

  it("does not import when cancelled after generateElevenLabsMusic returns", async () => {
    const handler = handlers.get(IPC_CHANNELS.musicGenerate);
    expect(handler).toBeTypeOf("function");

    generateElevenLabsMusic.mockImplementation(async (_request, deps) => {
      expect(deps?.signal?.aborted).toBe(false);
      registry.cancel(REQUEST_ID);
      return {
        audio: new Uint8Array([1, 2, 3]),
        metadata: {
          clientRequestId: REQUEST_ID,
          generationMode: "prompt",
          providerPrompt: "Warm pads",
        },
      };
    });

    await expect(handler?.({}, GENERATE_INPUT)).rejects.toThrow(/cancelled/i);
    expect(importAudioFromBytes).not.toHaveBeenCalled();
    expect(progressEmit).not.toHaveBeenCalledWith(
      "complete",
      expect.anything(),
    );
  });

  it("discards staged audio when cancelled during import", async () => {
    const generateHandler = handlers.get(IPC_CHANNELS.musicGenerate);
    const cancelHandler = handlers.get(IPC_CHANNELS.musicCancel);
    expect(generateHandler).toBeTypeOf("function");
    expect(cancelHandler).toBeTypeOf("function");

    let resolveImport!: (value: typeof IMPORTED_AUDIO) => void;
    let importStarted!: () => void;
    const importStartedPromise = new Promise<void>((resolve) => {
      importStarted = resolve;
    });
    importAudioFromBytes.mockImplementation(() => {
      importStarted();
      return new Promise((resolve) => {
        resolveImport = resolve;
      });
    });

    const generatePromise = generateHandler?.({}, GENERATE_INPUT);
    await importStartedPromise;
    await cancelHandler?.({}, REQUEST_ID);
    resolveImport(IMPORTED_AUDIO);

    await expect(generatePromise).rejects.toThrow(/cancelled/i);
    expect(deleteStagedAsset).toHaveBeenCalledOnce();
    expect(deleteStagedAsset).toHaveBeenCalledWith(
      IMPORTED_AUDIO.assetPath,
      GENERATE_INPUT.projectGeneration,
    );
    expect(progressEmit).not.toHaveBeenCalledWith(
      "complete",
      expect.anything(),
    );
  });

  it("still rejects cancellation when staged asset cleanup fails", async () => {
    const generateHandler = handlers.get(IPC_CHANNELS.musicGenerate);
    const cancelHandler = handlers.get(IPC_CHANNELS.musicCancel);
    expect(generateHandler).toBeTypeOf("function");
    expect(cancelHandler).toBeTypeOf("function");

    let resolveImport!: (value: typeof IMPORTED_AUDIO) => void;
    let importStarted!: () => void;
    const importStartedPromise = new Promise<void>((resolve) => {
      importStarted = resolve;
    });
    importAudioFromBytes.mockImplementation(() => {
      importStarted();
      return new Promise((resolve) => {
        resolveImport = resolve;
      });
    });
    deleteStagedAsset.mockRejectedValue(new Error("disk unavailable"));

    const generatePromise = generateHandler?.({}, GENERATE_INPUT);
    await importStartedPromise;
    await cancelHandler?.({}, REQUEST_ID);
    resolveImport(IMPORTED_AUDIO);

    await expect(generatePromise).rejects.toBeInstanceOf(MusicCancelledError);
    expect(deleteStagedAsset).toHaveBeenCalledWith(
      IMPORTED_AUDIO.assetPath,
      GENERATE_INPUT.projectGeneration,
    );
  });

  it("rejects invalid music cancel request ids", async () => {
    const cancelHandler = handlers.get(IPC_CHANNELS.musicCancel);
    expect(cancelHandler).toBeTypeOf("function");

    await expect(cancelHandler?.({}, "not-a-uuid")).rejects.toThrow();
  });

  it("returns a serializable provider failure envelope with a corrected plan", async () => {
    const handler = handlers.get(IPC_CHANNELS.musicGenerate);
    expect(handler).toBeTypeOf("function");

    const correctedPlan = createGenerationCompositionPlan([
      {
        text: "Safer intro",
        durationMs: 5000,
        positiveStyles: ["ambient"],
        negativeStyles: ["harsh"],
      },
    ]);
    generateElevenLabsMusic.mockRejectedValue(
      new MusicGenerationError(
        "ElevenLabs rejected the composition plan and provided a corrected suggestion. (Request ID: req-plan)",
        {
          requestId: "req-plan",
          promptSuggestion: "Use original styles only.",
          compositionPlanSuggestion: correctedPlan,
        },
      ),
    );

    const result = await handler?.({}, GENERATE_INPUT);

    expect(result).toEqual({
      kind: "music-provider-failure",
      message:
        "ElevenLabs rejected the composition plan and provided a corrected suggestion. (Request ID: req-plan)",
      requestId: "req-plan",
      promptSuggestion: "Use original styles only.",
      compositionPlanSuggestion: correctedPlan,
    });
    expect(importAudioFromBytes).not.toHaveBeenCalled();
  });

  it("returns imported audio with generation success metadata", async () => {
    const handler = handlers.get(IPC_CHANNELS.musicGenerate);
    expect(handler).toBeTypeOf("function");

    const result = await handler?.({}, GENERATE_INPUT);

    expect(result).toEqual({
      ...IMPORTED_AUDIO,
      generationSuccess: {
        clientRequestId: REQUEST_ID,
        generationMode: "prompt",
        providerPrompt: "Warm pads",
      },
    });
  });

  it("keeps a copy for other projects, and survives that copy failing", async () => {
    keep.mockRejectedValue(new Error("disk full"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(
      handlers.get(IPC_CHANNELS.musicGenerate)?.({}, GENERATE_INPUT),
    ).resolves.toMatchObject(IMPORTED_AUDIO);

    expect(keep).toHaveBeenCalledWith({
      audio: new Uint8Array([1, 2, 3]),
      prompt: "Warm pads",
      providerId: "elevenlabs",
      sourceFile: "/project/assets/generated.mp3",
    });
    await vi.waitFor(() => expect(logged).toHaveBeenCalled());
    logged.mockRestore();
  });

  it("returns structured failure without importing when generation metadata is invalid", async () => {
    generateElevenLabsMusic.mockResolvedValue({
      audio: new Uint8Array([1, 2, 3]),
      metadata: {
        clientRequestId: REQUEST_ID,
        generationMode: "prompt",
      },
      streamMetrics: {
        audioChunkCount: 1,
        decodedAudioBytes: 2048,
      },
    });

    const handler = handlers.get(IPC_CHANNELS.musicGenerate);
    const result = await handler?.({}, GENERATE_INPUT);

    expect(result).toEqual({
      kind: "music-provider-failure",
      message: "Music provider returned invalid generation metadata.",
    });
    expect(importAudioFromBytes).not.toHaveBeenCalled();
    expect(progressEmit).not.toHaveBeenCalledWith(
      "complete",
      expect.anything(),
    );
  });

  it("emits complete only after metadata validation and successful import", async () => {
    const handler = handlers.get(IPC_CHANNELS.musicGenerate);
    await handler?.({}, GENERATE_INPUT);

    expect(importAudioFromBytes).toHaveBeenCalledOnce();
    expect(progressEmit.mock.calls.at(-1)).toEqual([
      "complete",
      {
        audioChunkCount: 2,
        decodedAudioBytes: 4096,
      },
    ]);
    expect(progressRelease).toHaveBeenCalledOnce();
  });

  it("does not emit complete when import fails", async () => {
    importAudioFromBytes.mockRejectedValue(new StaleImportError());

    const handler = handlers.get(IPC_CHANNELS.musicGenerate);
    await expect(handler?.({}, GENERATE_INPUT)).rejects.toBeInstanceOf(
      StaleImportError,
    );
    expect(progressEmit).not.toHaveBeenCalledWith(
      "complete",
      expect.anything(),
    );
    expect(progressRelease).toHaveBeenCalledOnce();
  });
});

describe("registerMusicIpcHandlers inpaint", () => {
  let registry: MusicRequestRegistry;

  beforeEach(async () => {
    handlers.clear();
    registry = new MusicRequestRegistry();
    trustedWindow.mockReset();
    importAudioFromBytes.mockReset();
    deleteStagedAsset.mockReset();
    resolveApiKey.mockReset();
    inpaintMusic.mockReset();
    resolveApiKey.mockResolvedValue("test-key");
    resolveForGeneration.mockResolvedValue(null);
    importAudioFromBytes.mockResolvedValue({
      ...IMPORTED_AUDIO,
      assetPath: "assets/inpaint.mp3",
    });
    deleteStagedAsset.mockResolvedValue(undefined);
    inpaintMusic.mockResolvedValue({
      audio: new Uint8Array([9, 8, 7]),
      metadata: {
        clientRequestId: REQUEST_ID,
        generationMode: "inpaint",
        providerSongId: "new-song",
        sourceProviderSongId: "stored-song",
        submittedCompositionPlan: createGenerationCompositionPlan([
          {
            text: "[Edit] Warmer tone",
            durationMs: 4000,
            positiveStyles: ["warm"],
            negativeStyles: [],
          },
        ]),
      },
    });

    await registerHandlers(registry);
  });

  it("imports inpainted audio with provenance metadata", async () => {
    const handler = handlers.get(IPC_CHANNELS.musicInpaint);
    const plan = createGenerationCompositionPlan([
      {
        text: "[Edit] Warmer tone",
        durationMs: 4000,
        positiveStyles: ["warm"],
        negativeStyles: [],
      },
    ]);
    inpaintMusic.mockResolvedValue({
      audio: new Uint8Array([9, 8, 7]),
      metadata: {
        clientRequestId: REQUEST_ID,
        generationMode: "inpaint",
        providerSongId: "new-song",
        sourceProviderSongId: "stored-song",
        submittedCompositionPlan: plan,
      },
    });

    const result = await handler?.({}, INPAINT_INPUT);

    expect(result).toMatchObject({
      assetPath: "assets/inpaint.mp3",
      generationSuccess: {
        generationMode: "inpaint",
        providerSongId: "new-song",
        sourceProviderSongId: "stored-song",
      },
    });
    expect(inpaintMusic).toHaveBeenCalledOnce();
  });

  it.each([
    IPC_CHANNELS.musicInpaint,
    IPC_CHANNELS.musicExtend,
    IPC_CHANNELS.musicGenerateWithReference,
    IPC_CHANNELS.musicSeparateStems,
  ])("never sends a Splice sound to an AI model over %s", async (channel) => {
    const { SPLICE_AI_REFUSAL } = await import("../../shared/splice");
    const schemas = await Promise.all([
      import("../../shared/music-inpaint-schema"),
      import("../../shared/music-extend-schema"),
      import("../../shared/music-reference-conditioning-schema"),
      import("../../shared/music-stem-separation-schema"),
    ]);
    const request = { ...INPAINT_INPUT, assetPath: "assets/splice/loop.wav" };
    // Each request has fields of its own, which don't matter here.
    const parsers = [
      schemas[0].musicInpaintRequestSchema,
      schemas[1].musicExtendRequestSchema,
      schemas[2].musicReferenceConditioningRequestSchema,
      schemas[3].musicStemSeparationRequestSchema,
    ].map((schema) => vi.spyOn(schema, "parse").mockReturnValue(request as never));

    expect(await handlers.get(channel)?.({}, request)).toEqual({
      kind: "music-provider-failure",
      message: SPLICE_AI_REFUSAL,
    });
    expect(inpaintMusic).not.toHaveBeenCalled();
    for (const parser of parsers) parser.mockRestore();
  });

  it("returns structured local asset read failures without importing audio", async () => {
    const handler = handlers.get(IPC_CHANNELS.musicInpaint);
    const { MusicGenerationError } = await import(
      "@composer/ai-music/errors"
    );
    inpaintMusic.mockRejectedValue(
      new MusicGenerationError("Audio asset file is empty."),
    );

    const result = await handler?.({}, {
      ...INPAINT_INPUT,
      providerSongId: undefined,
    });

    expect(result).toEqual({
      kind: "music-provider-failure",
      message: "Audio asset file is empty.",
    });
    expect(importAudioFromBytes).not.toHaveBeenCalled();
  });

  it("aborts inpaint when the matching request id is cancelled", async () => {
    const inpaintHandler = handlers.get(IPC_CHANNELS.musicInpaint);
    const cancelHandler = handlers.get(IPC_CHANNELS.musicCancel);

    let capturedSignal: AbortSignal | undefined;
    let reachedInpaint!: () => void;
    const inpaintReached = new Promise<void>((resolve) => {
      reachedInpaint = resolve;
    });
    inpaintMusic.mockImplementation((_request, deps) =>
      new Promise((_resolve, reject) => {
        capturedSignal = deps?.signal;
        reachedInpaint();
        if (!deps?.signal) {
          reject(new Error("missing signal"));
          return;
        }
        if (deps.signal.aborted) {
          reject(new MusicCancelledError());
          return;
        }
        deps.signal.addEventListener(
          "abort",
          () => reject(new MusicCancelledError()),
          { once: true },
        );
      }),
    );

    const promise = inpaintHandler?.({}, INPAINT_INPUT);
    await inpaintReached;
    await cancelHandler?.({}, REQUEST_ID);
    expect(capturedSignal?.aborted).toBe(true);
    await expect(promise).rejects.toThrow(/cancelled/i);
    expect(importAudioFromBytes).not.toHaveBeenCalled();
  });

  it("discards staged inpaint audio when cancelled during import", async () => {
    const inpaintHandler = handlers.get(IPC_CHANNELS.musicInpaint);
    const cancelHandler = handlers.get(IPC_CHANNELS.musicCancel);

    let resolveImport!: (value: typeof IMPORTED_AUDIO) => void;
    let importStarted!: () => void;
    const importStartedPromise = new Promise<void>((resolve) => {
      importStarted = resolve;
    });
    importAudioFromBytes.mockImplementation(() => {
      importStarted();
      return new Promise((resolve) => {
        resolveImport = resolve;
      });
    });

    const promise = inpaintHandler?.({}, INPAINT_INPUT);
    await importStartedPromise;
    await cancelHandler?.({}, REQUEST_ID);
    resolveImport({
      ...IMPORTED_AUDIO,
      assetPath: "assets/inpaint.mp3",
    });

    await expect(promise).rejects.toThrow(/cancelled/i);
    expect(deleteStagedAsset).toHaveBeenCalledWith(
      "assets/inpaint.mp3",
      INPAINT_INPUT.projectGeneration,
    );
  });

  it("only aborts the cancelled inpaint request id", async () => {
    const inpaintHandler = handlers.get(IPC_CHANNELS.musicInpaint);
    const cancelHandler = handlers.get(IPC_CHANNELS.musicCancel);
    const otherRequestId = "00000000-0000-4000-8000-000000000099";

    inpaintMusic.mockImplementation((_request, deps) =>
      new Promise((resolve, reject) => {
        deps?.signal?.addEventListener(
          "abort",
          () => reject(new MusicCancelledError()),
          { once: true },
        );
        setTimeout(
          () =>
            resolve({
              audio: new Uint8Array([1]),
              metadata: {
                clientRequestId: otherRequestId,
                generationMode: "inpaint",
                providerSongId: "new-song",
                sourceProviderSongId: "stored-song",
                submittedCompositionPlan: createGenerationCompositionPlan([
                  {
                    text: "[Edit]",
                    durationMs: 4000,
                    positiveStyles: ["warm"],
                    negativeStyles: [],
                  },
                ]),
              },
            }),
          50,
        );
      }),
    );

    const promise = inpaintHandler?.({}, {
      ...INPAINT_INPUT,
      requestId: otherRequestId,
    });
    await cancelHandler?.({}, REQUEST_ID);
    await expect(promise).resolves.toMatchObject({
      generationSuccess: { providerSongId: "new-song" },
    });
  });
});

describe("registerMusicIpcHandlers stem separation", () => {
  const STEM_REQUEST = {
    requestId: REQUEST_ID,
    projectGeneration: 2,
    assetPath: "assets/clip.mp3",
  };

  let registry: MusicRequestRegistry;

  beforeEach(async () => {
    handlers.clear();
    registry = new MusicRequestRegistry();
    trustedWindow.mockReset();
    importAudioFromBytes.mockReset();
    deleteStagedAsset.mockReset();
    resolveApiKey.mockReset();
    separateMusicStems.mockReset();
    resolveApiKey.mockResolvedValue("test-key");
    resolveForGeneration.mockResolvedValue(null);
    deleteStagedAsset.mockResolvedValue(undefined);
    separateMusicStems.mockResolvedValue({
      stems: [
        {
          label: "vocals",
          fileName: "vocals.mp3",
          bytes: new Uint8Array([1, 2, 3]),
        },
        {
          label: "drums",
          fileName: "drums.mp3",
          bytes: new Uint8Array([4, 5, 6]),
        },
      ],
      metadata: {
        clientRequestId: REQUEST_ID,
        generationMode: "stemSeparation",
        providerRequestId: "provider-req-1",
      },
    });
    importAudioFromBytes
      .mockResolvedValueOnce({
        name: "vocals.mp3",
        assetPath: "assets/vocals.mp3",
        url: "composer-asset://vocals.mp3",
      })
      .mockResolvedValueOnce({
        name: "drums.mp3",
        assetPath: "assets/drums.mp3",
        url: "composer-asset://drums.mp3",
      });

    await registerHandlers(registry);
  });

  it("imports all stems and returns a validated success payload", async () => {
    const handler = handlers.get(IPC_CHANNELS.musicSeparateStems);
    const result = await handler?.({}, STEM_REQUEST);
    expect(musicStemSeparationSuccessSchema.parse(result)).toEqual({
      clientRequestId: REQUEST_ID,
      providerRequestId: "provider-req-1",
      stems: [
        {
          name: "vocals.mp3",
          assetPath: "assets/vocals.mp3",
          url: "composer-asset://vocals.mp3",
          stemLabel: "vocals",
        },
        {
          name: "drums.mp3",
          assetPath: "assets/drums.mp3",
          url: "composer-asset://drums.mp3",
          stemLabel: "drums",
        },
      ],
    });
  });

  it("rolls back partial imports when project generation is stale, but keeps the stems for later", async () => {
    importAudioFromBytes
      .mockReset()
      .mockResolvedValueOnce({
        name: "vocals.mp3",
        assetPath: "assets/vocals.mp3",
        url: "composer-asset://vocals.mp3",
      })
      .mockRejectedValueOnce(new StaleImportError());
    const handler = handlers.get(IPC_CHANNELS.musicSeparateStems);
    await expect(handler?.({}, STEM_REQUEST)).rejects.toThrow(
      /project changed/i,
    );
    await vi.waitFor(() => expect(keep).toHaveBeenCalledTimes(2));
    for (const [label, bytes] of [
      ["vocals", [1, 2, 3]],
      ["drums", [4, 5, 6]],
    ] as const) {
      expect(keep).toHaveBeenCalledWith(
        expect.objectContaining({
          audio: new Uint8Array(bytes),
          prompt: `${label} stem`,
        }),
      );
    }
    expect(deleteStagedAsset).toHaveBeenCalledWith(
      "assets/vocals.mp3",
      STEM_REQUEST.projectGeneration,
    );
  });

  it("rolls back partial imports when a later import fails", async () => {
    importAudioFromBytes
      .mockReset()
      .mockResolvedValueOnce({
        name: "vocals.mp3",
        assetPath: "assets/vocals.mp3",
        url: "composer-asset://vocals.mp3",
      })
      .mockRejectedValueOnce(new Error("import failed"));
    const handler = handlers.get(IPC_CHANNELS.musicSeparateStems);
    await expect(handler?.({}, STEM_REQUEST)).rejects.toThrow(/import failed/i);
    expect(deleteStagedAsset).toHaveBeenCalledWith(
      "assets/vocals.mp3",
      STEM_REQUEST.projectGeneration,
    );
  });

  it("cleans up imported stems when cancelled mid-import", async () => {
    importAudioFromBytes
      .mockReset()
      .mockImplementation(async () => {
        registry.cancel(REQUEST_ID);
        return {
          name: "vocals.mp3",
          assetPath: "assets/vocals.mp3",
          url: "composer-asset://vocals.mp3",
        };
      });
    const handler = handlers.get(IPC_CHANNELS.musicSeparateStems);
    await expect(handler?.({}, STEM_REQUEST)).rejects.toThrow(/cancelled/i);
    expect(deleteStagedAsset).toHaveBeenCalledWith(
      "assets/vocals.mp3",
      STEM_REQUEST.projectGeneration,
    );
  });

  it("cleans up imported stems when cancelled after import completes", async () => {
    importAudioFromBytes
      .mockReset()
      .mockResolvedValueOnce({
        name: "vocals.mp3",
        assetPath: "assets/vocals.mp3",
        url: "composer-asset://vocals.mp3",
      })
      .mockImplementation(async () => {
        registry.cancel(REQUEST_ID);
        return {
          name: "drums.mp3",
          assetPath: "assets/drums.mp3",
          url: "composer-asset://drums.mp3",
        };
      });
    const handler = handlers.get(IPC_CHANNELS.musicSeparateStems);
    await expect(handler?.({}, STEM_REQUEST)).rejects.toThrow(/cancelled/i);
    expect(deleteStagedAsset).toHaveBeenCalledWith(
      "assets/vocals.mp3",
      STEM_REQUEST.projectGeneration,
    );
    expect(deleteStagedAsset).toHaveBeenCalledWith(
      "assets/drums.mp3",
      STEM_REQUEST.projectGeneration,
    );
  });
});

describe("registerMusicIpcHandlers generate with reference", () => {
  const REFERENCE_INPUT = {
    requestId: REQUEST_ID,
    projectGeneration: 2,
    assetPath: "assets/clip.mp3",
    referenceRangeMs: { startMs: 1_000, endMs: 5_000 },
    outputDurationMs: 8_000,
    generation: {
      text: "[Layer] Driving drums",
      positiveStyles: ["driving"],
      negativeStyles: [] as string[],
    },
    conditionStrength: "high" as const,
    providerSongId: "stored-song",
  };

  let registry: MusicRequestRegistry;

  beforeEach(async () => {
    handlers.clear();
    registry = new MusicRequestRegistry();
    trustedWindow.mockReset();
    importAudioFromBytes.mockReset();
    deleteStagedAsset.mockReset();
    resolveApiKey.mockReset();
    generateMusicWithReference.mockReset();
    resolveApiKey.mockResolvedValue("test-key");
    resolveForGeneration.mockResolvedValue(null);
    importAudioFromBytes.mockResolvedValue({
      ...IMPORTED_AUDIO,
      assetPath: "assets/reference.mp3",
    });
    deleteStagedAsset.mockResolvedValue(undefined);
    generateMusicWithReference.mockResolvedValue({
      audio: new Uint8Array([9, 8, 7]),
      metadata: {
        clientRequestId: REQUEST_ID,
        generationMode: "referenceConditioning",
        providerSongId: "new-song",
        sourceProviderSongId: "stored-song",
        submittedCompositionPlan: createGenerationCompositionPlan([
          {
            text: "[Layer] Driving drums",
            durationMs: 8000,
            positiveStyles: ["driving"],
            negativeStyles: [],
            conditioningRef: {
              songId: "stored-song",
              rangeMs: { startMs: 1000, endMs: 5000 },
            },
            conditionStrength: "high",
          },
        ]),
      },
    });

    await registerHandlers(registry);
  });

  it("imports reference-conditioned audio with provenance metadata", async () => {
    const handler = handlers.get(IPC_CHANNELS.musicGenerateWithReference);
    const result = await handler?.({}, REFERENCE_INPUT);

    expect(result).toMatchObject({
      assetPath: "assets/reference.mp3",
      generationSuccess: {
        generationMode: "referenceConditioning",
        providerSongId: "new-song",
        sourceProviderSongId: "stored-song",
      },
    });
    expect(generateMusicWithReference).toHaveBeenCalledOnce();
  });

  it("aborts when the matching request id is cancelled during compose", async () => {
    const referenceHandler = handlers.get(IPC_CHANNELS.musicGenerateWithReference);
    const cancelHandler = handlers.get(IPC_CHANNELS.musicCancel);

    let capturedSignal: AbortSignal | undefined;
    let reachedReference!: () => void;
    const referenceReached = new Promise<void>((resolve) => {
      reachedReference = resolve;
    });
    generateMusicWithReference.mockImplementation((_request, deps) =>
      new Promise((_resolve, reject) => {
        capturedSignal = deps?.signal;
        reachedReference();
        if (!deps?.signal) {
          reject(new Error("missing signal"));
          return;
        }
        if (deps.signal.aborted) {
          reject(new MusicCancelledError());
          return;
        }
        deps.signal.addEventListener(
          "abort",
          () => reject(new MusicCancelledError()),
          { once: true },
        );
      }),
    );

    const promise = referenceHandler?.({}, REFERENCE_INPUT);
    await referenceReached;
    await cancelHandler?.({}, REQUEST_ID);
    expect(capturedSignal?.aborted).toBe(true);
    await expect(promise).rejects.toThrow(/cancelled/i);
    expect(importAudioFromBytes).not.toHaveBeenCalled();
  });

  it("discards staged reference audio when cancelled during import", async () => {
    const referenceHandler = handlers.get(IPC_CHANNELS.musicGenerateWithReference);
    const cancelHandler = handlers.get(IPC_CHANNELS.musicCancel);

    let resolveImport!: (value: typeof IMPORTED_AUDIO) => void;
    let importStarted!: () => void;
    const importStartedPromise = new Promise<void>((resolve) => {
      importStarted = resolve;
    });
    importAudioFromBytes.mockImplementation(() => {
      importStarted();
      return new Promise((resolve) => {
        resolveImport = resolve;
      });
    });

    const promise = referenceHandler?.({}, REFERENCE_INPUT);
    await importStartedPromise;
    await cancelHandler?.({}, REQUEST_ID);
    resolveImport({
      ...IMPORTED_AUDIO,
      assetPath: "assets/reference.mp3",
    });

    await expect(promise).rejects.toThrow(/cancelled/i);
    expect(deleteStagedAsset).toHaveBeenCalledWith(
      "assets/reference.mp3",
      REFERENCE_INPUT.projectGeneration,
    );
  });

  it("returns a provider failure envelope without importing audio", async () => {
    const handler = handlers.get(IPC_CHANNELS.musicGenerateWithReference);
    generateMusicWithReference.mockRejectedValue(
      new MusicGenerationError("Copyright screening rejected the upload."),
    );

    const result = await handler?.({}, REFERENCE_INPUT);

    expect(result).toEqual({
      kind: "music-provider-failure",
      message: "Copyright screening rejected the upload.",
    });
    expect(importAudioFromBytes).not.toHaveBeenCalled();
  });

  it("reports that the project changed when the import is stale", async () => {
    importAudioFromBytes.mockRejectedValueOnce(new StaleImportError());
    const handler = handlers.get(IPC_CHANNELS.musicGenerateWithReference);

    await expect(handler?.({}, REFERENCE_INPUT)).rejects.toThrow(
      /project changed/i,
    );
    expect(generateMusicWithReference).toHaveBeenCalledOnce();
    // Paid for, so it stays in the library.
    await vi.waitFor(() => expect(keep).toHaveBeenCalledOnce());
  });

  it("names the saved file after the audio it contains", async () => {
    generateElevenLabsMusic.mockResolvedValue({
      audio: new Uint8Array(Buffer.from("RIFF0000WAVEfmt ")),
      metadata: {
        clientRequestId: REQUEST_ID,
        generationMode: "prompt",
        providerPrompt: "Warm pads",
      },
    });
    await handlers.get(IPC_CHANNELS.musicGenerate)!(
      { sender: {} },
      {
        prompt: "Warm pads",
        musicLengthMs: 8_000,
        projectGeneration: 0,
        requestId: REQUEST_ID,
      },
    );
    expect(importAudioFromBytes.mock.calls[0]![0]).toMatch(/\.wav$/);
  });

  it("rejects a prompt request longer than the provider allows", async () => {
    await expect(
      handlers.get(IPC_CHANNELS.musicGenerate)!(
        { sender: {} },
        {
          prompt: "Warm pads",
          musicLengthMs: 600_001,
          projectGeneration: 0,
          requestId: REQUEST_ID,
        },
      ),
    ).rejects.toThrow();
    expect(generateElevenLabsMusic).not.toHaveBeenCalled();
  });

  it("lets Gemini listen", async () => {
    listen.mockResolvedValue({ summary: "A loop" });
    await expect(
      handlers.get(IPC_CHANNELS.musicListen)!({}, {
        requestId: REQUEST_ID,
        wav: new Uint8Array(100),
        tempoBpm: 120,
        timeSignature: "4/4",
        bars: 2,
      }),
    ).resolves.toEqual({ summary: "A loop" });
  });
});

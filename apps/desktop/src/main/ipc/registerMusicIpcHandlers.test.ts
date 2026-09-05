import { beforeEach, describe, expect, it, vi } from "vitest";
import { MusicGenerationError } from "../../shared/music-generation-failure";
import { MusicCancelledError } from "../../shared/music-errors";
import { IPC_CHANNELS } from "../../shared/ipc";
import { MusicRequestRegistry } from "../music-request-registry";

const handlers = new Map<string, (...args: unknown[]) => unknown>();

vi.mock("electron", () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => {
      handlers.set(channel, handler);
    },
  },
}));

const trustedWindow = vi.fn();
const importAudioFromBytes = vi.fn();
const deleteStagedAsset = vi.fn();
const resolveApiKey = vi.fn();
const generateMusicDetailed = vi.fn();
const draftCompositionPlan = vi.fn();

vi.mock("../music-service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../music-service")>();
  return {
    ...actual,
    generateMusicDetailed,
    draftCompositionPlan,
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

describe("registerMusicIpcHandlers", () => {
  let registry: MusicRequestRegistry;

  beforeEach(async () => {
    handlers.clear();
    registry = new MusicRequestRegistry();
    trustedWindow.mockReset();
    importAudioFromBytes.mockReset();
    deleteStagedAsset.mockReset();
    resolveApiKey.mockReset();
    generateMusicDetailed.mockReset();
    draftCompositionPlan.mockReset();
    resolveApiKey.mockResolvedValue("test-key");
    importAudioFromBytes.mockResolvedValue(IMPORTED_AUDIO);
    deleteStagedAsset.mockResolvedValue(undefined);
    generateMusicDetailed.mockResolvedValue({
      audio: new Uint8Array([1, 2, 3]),
      metadata: {
        clientRequestId: REQUEST_ID,
        generationMode: "prompt",
        providerPrompt: "Warm pads",
      },
    });
    draftCompositionPlan.mockResolvedValue({ chunks: [] });

    const { registerMusicIpcHandlers } = await import("./registerMusicIpcHandlers");
    registerMusicIpcHandlers(
      trustedWindow,
      { importAudioFromBytes, deleteStagedAsset } as never,
      { resolveApiKey } as never,
      registry,
    );
  });

  it("registers generate requests with abort signals and cleans them up", async () => {
    const handler = handlers.get(IPC_CHANNELS.musicGenerate);
    expect(handler).toBeTypeOf("function");

    let capturedSignal: AbortSignal | undefined;
    generateMusicDetailed.mockImplementation(async (_request, deps) => {
      capturedSignal = deps?.signal;
      return {
        audio: new Uint8Array([1]),
        metadata: {
          clientRequestId: REQUEST_ID,
          generationMode: "prompt",
          providerPrompt: "Warm pads",
        },
      };
    });

    await handler?.({}, GENERATE_INPUT);

    expect(generateMusicDetailed).toHaveBeenCalledOnce();
    expect(capturedSignal?.aborted).toBe(false);
  });

  it("wires musicCancel to abort only the matching request id", async () => {
    const generateHandler = handlers.get(IPC_CHANNELS.musicGenerate);
    const cancelHandler = handlers.get(IPC_CHANNELS.musicCancel);
    expect(generateHandler).toBeTypeOf("function");
    expect(cancelHandler).toBeTypeOf("function");

    let capturedSignal: AbortSignal | undefined;
    generateMusicDetailed.mockImplementation((_request, deps) =>
      new Promise((resolve, reject) => {
        const signal = deps?.signal;
        capturedSignal = signal;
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

    await cancelHandler?.({}, REQUEST_ID);
    expect(capturedSignal?.aborted).toBe(true);

    await expect(generatePromise).rejects.toThrow(/cancelled/i);
    expect(importAudioFromBytes).not.toHaveBeenCalled();
  });

  it("does not import when cancelled after generateMusicDetailed returns", async () => {
    const handler = handlers.get(IPC_CHANNELS.musicGenerate);
    expect(handler).toBeTypeOf("function");

    generateMusicDetailed.mockImplementation(async (_request, deps) => {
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

    const correctedPlan = {
      chunks: [
        {
          text: "Safer intro",
          durationMs: 5000,
          positiveStyles: ["ambient"],
          negativeStyles: ["harsh"],
        },
      ],
    };
    generateMusicDetailed.mockRejectedValue(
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
});

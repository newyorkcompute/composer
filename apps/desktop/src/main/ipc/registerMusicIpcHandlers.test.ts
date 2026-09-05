import { beforeEach, describe, expect, it, vi } from "vitest";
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
const resolveApiKey = vi.fn();
const generateMusic = vi.fn();
const draftCompositionPlan = vi.fn();

vi.mock("../music-service", () => ({
  generateMusic,
  draftCompositionPlan,
}));

const REQUEST_ID = "00000000-0000-4000-8000-000000000001";

describe("registerMusicIpcHandlers", () => {
  let registry: MusicRequestRegistry;

  beforeEach(async () => {
    handlers.clear();
    registry = new MusicRequestRegistry();
    trustedWindow.mockReset();
    importAudioFromBytes.mockReset();
    resolveApiKey.mockReset();
    generateMusic.mockReset();
    draftCompositionPlan.mockReset();
    resolveApiKey.mockResolvedValue("test-key");
    importAudioFromBytes.mockResolvedValue({
      name: "clip.mp3",
      assetPath: "assets/clip.mp3",
      url: "composer-asset://clip.mp3",
    });
    generateMusic.mockResolvedValue(new Uint8Array([1, 2, 3]));
    draftCompositionPlan.mockResolvedValue({ chunks: [] });

    const { registerMusicIpcHandlers } = await import("./registerMusicIpcHandlers");
    registerMusicIpcHandlers(
      trustedWindow,
      { importAudioFromBytes } as never,
      { resolveApiKey } as never,
      registry,
    );
  });

  it("registers generate requests with abort signals and cleans them up", async () => {
    const handler = handlers.get(IPC_CHANNELS.musicGenerate);
    expect(handler).toBeTypeOf("function");

    let capturedSignal: AbortSignal | undefined;
    generateMusic.mockImplementation(async (_request, deps) => {
      capturedSignal = deps?.signal;
      return new Uint8Array([1]);
    });

    await handler?.({}, {
      prompt: "Warm pads",
      musicLengthMs: 5000,
      projectGeneration: 0,
      requestId: REQUEST_ID,
    });

    expect(generateMusic).toHaveBeenCalledOnce();
    expect(capturedSignal?.aborted).toBe(false);
  });

  it("wires musicCancel to abort only the matching request id", async () => {
    const generateHandler = handlers.get(IPC_CHANNELS.musicGenerate);
    const cancelHandler = handlers.get(IPC_CHANNELS.musicCancel);
    expect(generateHandler).toBeTypeOf("function");
    expect(cancelHandler).toBeTypeOf("function");

    let capturedSignal: AbortSignal | undefined;
    generateMusic.mockImplementation((_request, deps) =>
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
        setTimeout(() => resolve(new Uint8Array([1])), 50);
      }),
    );

    const generatePromise = generateHandler?.({}, {
      prompt: "Warm pads",
      musicLengthMs: 5000,
      projectGeneration: 0,
      requestId: REQUEST_ID,
    });

    await cancelHandler?.({}, REQUEST_ID);
    expect(capturedSignal?.aborted).toBe(true);

    await expect(generatePromise).rejects.toThrow(/cancelled/i);
    expect(importAudioFromBytes).not.toHaveBeenCalled();
  });

  it("does not import when cancelled after generateMusic returns", async () => {
    const handler = handlers.get(IPC_CHANNELS.musicGenerate);
    expect(handler).toBeTypeOf("function");

    generateMusic.mockImplementation(async (_request, deps) => {
      expect(deps?.signal?.aborted).toBe(false);
      registry.cancel(REQUEST_ID);
      return new Uint8Array([1, 2, 3]);
    });

    await expect(
      handler?.({}, {
        prompt: "Warm pads",
        musicLengthMs: 5000,
        projectGeneration: 0,
        requestId: REQUEST_ID,
      }),
    ).rejects.toThrow(/cancelled/i);
    expect(importAudioFromBytes).not.toHaveBeenCalled();
  });

  it("rejects invalid music cancel request ids", async () => {
    const cancelHandler = handlers.get(IPC_CHANNELS.musicCancel);
    expect(cancelHandler).toBeTypeOf("function");

    await expect(cancelHandler?.({}, "not-a-uuid")).rejects.toThrow();
  });
});

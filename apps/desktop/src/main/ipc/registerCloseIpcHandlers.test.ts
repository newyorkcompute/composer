import { beforeEach, describe, expect, it, vi } from "vitest";

import { IPC_CHANNELS } from "../../shared/ipc";
import type { MainAppState } from "./types";

const handlers = new Map<string, (...args: unknown[]) => unknown>();

const { quit } = vi.hoisted(() => ({ quit: vi.fn() }));

vi.mock("electron", () => ({
  app: { quit },
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => {
      handlers.set(channel, handler);
    },
  },
}));

const trustedWindow = vi.fn();
const getMainWindow = vi.fn();

function createAppState(): MainAppState {
  return {
    projectContentDirty: true,
    previewActive: false,
    previewActiveSuppressed: false,
    dirtyProjectGeneration: 2,
    dirtySequence: 1,
    forceClose: false,
    quitting: false,
    menuCanUndo: false,
    menuCanRedo: false,
  };
}

let appState: MainAppState;

async function invoke(saved?: unknown): Promise<unknown> {
  const handler = handlers.get(IPC_CHANNELS.closeResponse);
  expect(handler).toBeTypeOf("function");
  return handler?.({}, saved);
}

describe("registerCloseIpcHandlers", () => {
  beforeEach(async () => {
    handlers.clear();
    vi.clearAllMocks();
    trustedWindow.mockReturnValue({ id: "main" });
    appState = createAppState();

    const { registerCloseIpcHandlers } = await import(
      "./registerCloseIpcHandlers"
    );
    registerCloseIpcHandlers(trustedWindow, getMainWindow, appState);
  });

  it("closes the window after a saved close response", async () => {
    const close = vi.fn();
    getMainWindow.mockReturnValue({ close });

    await invoke(true);

    expect(appState.projectContentDirty).toBe(false);
    expect(appState.forceClose).toBe(true);
    expect(close).toHaveBeenCalledOnce();
    expect(quit).not.toHaveBeenCalled();
  });

  it("quits after a save when quitting closed the window", async () => {
    const close = vi.fn();
    getMainWindow.mockReturnValue({ close });
    appState.quitting = true;

    await invoke(true);

    expect(appState.forceClose).toBe(true);
    expect(quit).toHaveBeenCalledOnce();
  });

  it("forgets the quit when the save was cancelled", async () => {
    getMainWindow.mockReturnValue({ close: vi.fn() });
    appState.quitting = true;

    await invoke(false);

    expect(appState.quitting).toBe(false);
    expect(quit).not.toHaveBeenCalled();
  });

  it("leaves the window open when the renderer did not save", async () => {
    const close = vi.fn();
    getMainWindow.mockReturnValue({ close });

    await invoke(false);
    await invoke("true");

    expect(appState.projectContentDirty).toBe(true);
    expect(appState.forceClose).toBe(false);
    expect(close).not.toHaveBeenCalled();
  });

  it("does not clear dirty state when the main window is already gone", async () => {
    getMainWindow.mockReturnValue(null);

    await invoke(true);

    expect(appState.projectContentDirty).toBe(true);
    expect(appState.forceClose).toBe(false);
  });

  it("rejects an untrusted close response before closing", async () => {
    const close = vi.fn();
    getMainWindow.mockReturnValue({ close });
    trustedWindow.mockImplementation(() => {
      throw new Error("Rejected IPC from an untrusted renderer.");
    });

    await expect(invoke(true)).rejects.toThrow(/untrusted renderer/i);

    expect(getMainWindow).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    expect(appState.projectContentDirty).toBe(true);
    expect(appState.forceClose).toBe(false);
  });
});

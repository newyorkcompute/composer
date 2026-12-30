import { beforeEach, describe, expect, it, vi } from "vitest";

import { IPC_CHANNELS } from "../../shared/ipc";
import { PendingChanges } from "../pending-changes";
import type { MainAppState } from "./types";
import { createAppState, handlers, rejectUntrusted } from "../../test/ipc-handlers";

const { quit } = vi.hoisted(() => ({ quit: vi.fn() }));

vi.mock("electron", async () => ({
  app: { quit },
  ipcMain: (await import("../../test/ipc-handlers")).ipcMain,
}));

const trustedWindow = vi.fn();
const getMainWindow = vi.fn();
const requestAutosave = vi.fn();
const pendingChanges = new PendingChanges(requestAutosave);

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
    appState = createAppState({
      projectContentDirty: true,
      dirtyProjectGeneration: 2,
      dirtySequence: 1,
    });

    const { registerCloseIpcHandlers } = await import(
      "./registerCloseIpcHandlers"
    );
    registerCloseIpcHandlers(trustedWindow, getMainWindow, appState, pendingChanges);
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
    appState.quitting = "quit";

    await invoke(true);

    expect(appState.forceClose).toBe(true);
    expect(quit).toHaveBeenCalledOnce();
  });

  it("forgets the quit when the save was cancelled", async () => {
    getMainWindow.mockReturnValue({ close: vi.fn() });
    appState.quitting = "quit";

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

  it("tells who waits for changes whether the page got them into the project", async () => {
    for (const isInProject of [true, false]) {
      const saving = pendingChanges.save();
      await handlers.get(IPC_CHANNELS.autosaveResponse)?.({}, requestAutosave.mock.lastCall![0], isInProject);
      await expect(saving).resolves.toBe(isInProject);
    }
    expect(requestAutosave).toHaveBeenCalledTimes(2);
  });

  it("rejects an untrusted close response before closing", async () => {
    const close = vi.fn();
    getMainWindow.mockReturnValue({ close });
    rejectUntrusted(trustedWindow);

    await expect(invoke(true)).rejects.toThrow(/untrusted renderer/i);

    expect(getMainWindow).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    expect(appState.projectContentDirty).toBe(true);
    expect(appState.forceClose).toBe(false);
  });
});

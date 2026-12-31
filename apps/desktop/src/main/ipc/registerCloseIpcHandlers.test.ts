import { beforeEach, describe, expect, it, vi } from "vitest";

import { IPC_CHANNELS } from "../../shared/ipc";
import { fakeProjectWindow, handlers, invoke, rejectUntrusted } from "../../test/ipc-handlers";
import { registerCloseIpcHandlers } from "./registerCloseIpcHandlers";

vi.mock("electron", async () => ({
  ipcMain: (await import("../../test/ipc-handlers")).ipcMain,
}));

const trustedWindow = vi.fn();

describe("registerCloseIpcHandlers", () => {
  beforeEach(() => {
    handlers.clear();
    trustedWindow.mockReset();
    registerCloseIpcHandlers(trustedWindow);
  });

  it("tells who waits whether the page saved the song before closing", async () => {
    const { window } = fakeProjectWindow();
    trustedWindow.mockReturnValue(window);
    for (const [answer, saved] of [[true, true], [false, false], ["true", false]] as const) {
      const saving = window.saveBeforeClose.request();
      await invoke(IPC_CHANNELS.closeResponse, answer);
      await expect(saving).resolves.toBe(saved);
    }
  });

  it("tells who waits for changes whether the page got them into the project", async () => {
    const { window, send } = fakeProjectWindow();
    trustedWindow.mockReturnValue(window);
    for (const isInProject of [true, false]) {
      const saving = window.pendingChanges.save();
      await invoke(IPC_CHANNELS.autosaveResponse, send.mock.lastCall![1], isInProject);
      await expect(saving).resolves.toBe(isInProject);
    }
  });

  it("takes no answer from an untrusted page", async () => {
    rejectUntrusted(trustedWindow);
    await expect(invoke(IPC_CHANNELS.closeResponse, true)).rejects.toThrow(/untrusted renderer/i);
  });
});

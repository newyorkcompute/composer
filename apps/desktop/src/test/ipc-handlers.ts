import { expect, type Mock } from "vitest";
import type { MainAppState } from "../main/ipc/types";

type Handler = (...args: unknown[]) => unknown;

/** What the code under test registered with the fake `ipcMain`. */
export const handlers = new Map<string, Handler>();

export const ipcMain = {
  handle: (channel: string, handler: Handler) => {
    handlers.set(channel, handler);
  },
};

export async function invoke(channel: string, ...args: unknown[]): Promise<unknown> {
  const handler = handlers.get(channel);
  expect(handler, channel).toBeTypeOf("function");
  return handler?.({}, ...args);
}

export function rejectUntrusted(trustedWindow: Mock): void {
  trustedWindow.mockImplementation(() => {
    throw new Error("Rejected IPC from an untrusted renderer.");
  });
}

export function createAppState(overrides: Partial<MainAppState> = {}): MainAppState {
  return {
    projectContentDirty: false,
    previewActive: false,
    previewActiveSuppressed: false,
    dirtyProjectGeneration: 0,
    dirtySequence: 0,
    forceClose: false,
    quitting: false,
    menuCanUndo: false,
    menuCanRedo: false,
    ...overrides,
  };
}

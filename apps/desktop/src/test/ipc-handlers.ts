import { expect, vi, type Mock } from "vitest";
import { IPC_CHANNELS } from "../shared/ipc";
import { PendingChanges, PageAnswer } from "../main/pending-changes";
import type { ProjectServices, ProjectWindow, ProjectWindowState } from "../main/project-window";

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

type FakeServices = { [Name in keyof ProjectServices]?: object };

/** A window without Electron. What the page would receive goes to `send`. */
export function fakeProjectWindow(
  services: FakeServices = {},
  { state, ...overrides }: Partial<Record<Exclude<keyof ProjectWindow, "state">, unknown>> & {
    state?: Partial<ProjectWindowState>;
  } = {},
) {
  const send = vi.fn();
  const showError = vi.fn(async () => undefined);
  const window = {
    number: 1,
    browserWindow: { id: "browser window", close: vi.fn() },
    webContents: { id: "page" },
    services,
    state: {
      projectContentDirty: false,
      previewActive: false,
      previewActiveSuppressed: false,
      dirtyProjectGeneration: 0,
      dirtySequence: 0,
      forceClose: false,
      menuCanUndo: false,
      menuCanRedo: false,
      ...state,
    },
    pendingChanges: new PendingChanges((requestId) => send(IPC_CHANNELS.requestAutosave, requestId)),
    saveBeforeClose: new PageAnswer(() => send(IPC_CHANNELS.requestSaveBeforeClose)),
    musicRequests: new Set<string>(),
    isClosed: false,
    show: vi.fn(),
    hide: vi.fn(),
    send,
    showError,
    ...overrides,
  };
  return { window: window as unknown as ProjectWindow, send, showError };
}

import { beforeEach, describe, expect, it, vi } from "vitest";

import { IPC_CHANNELS } from "../../shared/ipc";

const handlers = new Map<string, (...args: unknown[]) => unknown>();
const registrationCounts = new Map<string, number>();

vi.mock("electron", () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => {
      registrationCounts.set(channel, (registrationCounts.get(channel) ?? 0) + 1);
      handlers.set(channel, handler);
    },
  },
}));

/**
 * Main pushes these to the renderer. They are not ipcMain.handle channels.
 */
const RENDERER_PUSH_CHANNELS = new Set<string>([
  IPC_CHANNELS.agentChunk,
  IPC_CHANNELS.aiSpend,
  IPC_CHANNELS.creditsChanged,
  IPC_CHANNELS.libraryScanProgress,
  IPC_CHANNELS.musicProgress,
  IPC_CHANNELS.musicStemModelProgress,
  IPC_CHANNELS.menuCommand,
  IPC_CHANNELS.accountChanged,
  IPC_CHANNELS.accountSignInDeclined,
  IPC_CHANNELS.updatesChanged,
  IPC_CHANNELS.nativeEngineStatus,
  IPC_CHANNELS.nativeEngineExit,
  IPC_CHANNELS.nativeEnginePlugin,
  IPC_CHANNELS.projectOpened,
  IPC_CHANNELS.previewDiscardedByMain,
  IPC_CHANNELS.requestSaveBeforeClose,
  IPC_CHANNELS.requestAutosave,
  IPC_CHANNELS.versionRestored,
  IPC_CHANNELS.mcpToolCall,
  IPC_CHANNELS.libraryGeneratedChanged,
]);

describe("registerIpcHandlers", () => {
  beforeEach(async () => {
    handlers.clear();
    registrationCounts.clear();

    const { registerIpcHandlers } = await import("./registerIpcHandlers");
    registerIpcHandlers({
      windows: {} as never,
      account: { onChange: () => () => undefined } as never,
      updates: {} as never,
      projectsFolder: {} as never,
      appearance: {} as never,
      welcome: {} as never,
      updateNews: {} as never,
      reports: { count: vi.fn() } as never,
      credits: {} as never,
      sampleLibrary: {} as never,
      splice: {} as never,
      generatedLibrary: {} as never,
      stemModel: {} as never,
      settings: {} as never,
      geminiSettings: {} as never,
    aceMusicSettings: {} as never,
    murekaSettings: {} as never,
      codex: {} as never,
      anthropicSettings: {} as never,
      chatProvider: {} as never,
      openAiSettings: {} as never,
      finetuneService: {} as never,
      finetuneSelection: {} as never,
      feedback: {} as never,
      otherApps: {} as never,
      rebuildApplicationMenu: async () => {},
      syncEditHistoryMenuState: () => {},
    });
  });

  it("registers each invoke channel once and leaves push channels unhandled", () => {
    const invokeChannels = Object.values(IPC_CHANNELS).filter(
      (channel) => !RENDERER_PUSH_CHANNELS.has(channel),
    );

    expect([...handlers.keys()].sort()).toEqual([...invokeChannels].sort());
    expect(
      [...registrationCounts.entries()].filter(([, count]) => count !== 1),
    ).toEqual([]);
    for (const handler of handlers.values()) {
      expect(handler).toBeTypeOf("function");
    }
    for (const channel of RENDERER_PUSH_CHANNELS) {
      expect(handlers.has(channel), channel).toBe(false);
    }
  });
});

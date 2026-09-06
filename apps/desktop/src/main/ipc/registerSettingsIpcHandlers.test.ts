import { beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_OPENAI_BASE_URL, DEFAULT_OPENAI_MODEL } from "../../shared/openai-settings";
import { IPC_CHANNELS } from "../../shared/ipc";

const handlers = new Map<string, (...args: unknown[]) => unknown>();

vi.mock("electron", () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => {
      handlers.set(channel, handler);
    },
  },
}));

const trustedWindow = vi.fn();
const getStatus = vi.fn();
const setConfig = vi.fn();
const removeConfig = vi.fn();
const testConnection = vi.fn();

describe("registerSettingsIpcHandlers OpenAI boundary", () => {
  beforeEach(async () => {
    handlers.clear();
    trustedWindow.mockReset();
    getStatus.mockReset();
    setConfig.mockReset();
    removeConfig.mockReset();
    testConnection.mockReset();

    getStatus.mockResolvedValue({
      configured: true,
      source: "stored",
      secureStorageAvailable: true,
      baseURL: DEFAULT_OPENAI_BASE_URL,
      model: DEFAULT_OPENAI_MODEL,
      customBaseUrl: false,
    });
    setConfig.mockResolvedValue({
      configured: true,
      source: "stored",
      secureStorageAvailable: true,
      baseURL: DEFAULT_OPENAI_BASE_URL,
      model: DEFAULT_OPENAI_MODEL,
      customBaseUrl: false,
    });
    removeConfig.mockResolvedValue({
      configured: false,
      source: "none",
      secureStorageAvailable: true,
      baseURL: DEFAULT_OPENAI_BASE_URL,
      model: DEFAULT_OPENAI_MODEL,
      customBaseUrl: false,
    });
    testConnection.mockResolvedValue({ ok: true });

    const { registerSettingsIpcHandlers } = await import("./registerSettingsIpcHandlers");
    registerSettingsIpcHandlers(
      trustedWindow,
      {
        getStatus: vi.fn(),
        setApiKey: vi.fn(),
        removeApiKey: vi.fn(),
        testConnection: vi.fn(),
      } as never,
      {
        getStatus,
        setConfig,
        removeConfig,
        testConnection,
      } as never,
    );
  });

  it("rejects untrusted renderer invocations", async () => {
    trustedWindow.mockImplementation(() => {
      throw new Error("Rejected IPC from an untrusted renderer.");
    });
    const handler = handlers.get(IPC_CHANNELS.settingsGetOpenAi);
    expect(handler).toBeTypeOf("function");

    await expect(async () => handler?.({}, {})).rejects.toThrow(
      /untrusted renderer/i,
    );
    expect(getStatus).not.toHaveBeenCalled();
  });

  it("returns OpenAI status without exposing an API key", async () => {
    trustedWindow.mockReturnValue({ isDestroyed: () => false });
    const handler = handlers.get(IPC_CHANNELS.settingsGetOpenAi);

    await expect(handler?.({}, {})).resolves.toEqual({
      configured: true,
      source: "stored",
      secureStorageAvailable: true,
      baseURL: DEFAULT_OPENAI_BASE_URL,
      model: DEFAULT_OPENAI_MODEL,
      customBaseUrl: false,
    });
    expect(JSON.stringify(getStatus.mock.results[0]?.value)).not.toMatch(/sk-/);
  });

  it("validates strict OpenAI set input at the service boundary", async () => {
    trustedWindow.mockReturnValue({ isDestroyed: () => false });
    setConfig.mockRejectedValue(new Error("Invalid input."));
    const handler = handlers.get(IPC_CHANNELS.settingsSetOpenAi);

    await expect(
      handler?.({}, { apiKey: "sk-test", extra: "nope" }),
    ).rejects.toThrow(/invalid input/i);
    expect(setConfig).toHaveBeenCalledWith({ apiKey: "sk-test", extra: "nope" });
  });
});

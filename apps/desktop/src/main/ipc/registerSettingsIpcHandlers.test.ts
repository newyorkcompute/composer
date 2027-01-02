import { beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_OPENAI_BASE_URL } from "../../shared/openai-settings";
import { DEFAULT_OPENAI_MODEL } from "@composer/assistant/chat-models";
import { IPC_CHANNELS } from "../../shared/ipc";
import { fakeProjectWindow, handlers, rejectUntrusted } from "../../test/ipc-handlers";

vi.mock("electron", async () => ({
  ipcMain: (await import("../../test/ipc-handlers")).ipcMain,
}));

const trustedWindow = vi.fn();
const getStatus = vi.fn();
const setConfig = vi.fn();
const removeConfig = vi.fn();
const testConnection = vi.fn();
const getElevenLabsStatus = vi.fn();
const setElevenLabsApiKey = vi.fn();
const removeElevenLabsApiKey = vi.fn();
const testElevenLabsConnection = vi.fn();
const getGeminiStatus = vi.fn();
const setGeminiApiKey = vi.fn();
const removeGeminiApiKey = vi.fn();
const testGeminiConnection = vi.fn();
const getAnthropicStatus = vi.fn();
const getAceMusicStatus = vi.fn();
const getMurekaStatus = vi.fn();
const getCodexStatus = vi.fn();
const connectCodex = vi.fn();
const disconnectCodex = vi.fn();
const setAceMusicApiKey = vi.fn();
const setMurekaApiKey = vi.fn();
const setAnthropicApiKey = vi.fn();
const getMusicProviders = vi.fn();
const MUSIC_PROVIDERS = {
  activeProviderId: "lyria",
  configuredProviderIds: ["lyria"],
};
const selectMusicProvider = vi.fn();
const selectChatProvider = vi.fn();
const getAppearance = vi.fn();
const setAppearance = vi.fn();
const getProjectsFolder = vi.fn();
const chooseProjectsFolder = vi.fn();
const resetProjectsFolder = vi.fn();

const ELEVENLABS_STATUS = {
  configured: true,
  source: "stored" as const,
  secureStorageAvailable: true,
};

const projectWindow = (overrides = {}) =>
  fakeProjectWindow(
    { musicProviders: { getStatus: getMusicProviders, select: selectMusicProvider } },
    overrides,
  ).window;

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
    getElevenLabsStatus.mockReset();
    setElevenLabsApiKey.mockReset();
    removeElevenLabsApiKey.mockReset();
    testElevenLabsConnection.mockReset();
    getElevenLabsStatus.mockResolvedValue(ELEVENLABS_STATUS);
    setElevenLabsApiKey.mockResolvedValue(ELEVENLABS_STATUS);
    removeElevenLabsApiKey.mockResolvedValue({
      configured: false,
      source: "none",
      secureStorageAvailable: true,
    });
    testElevenLabsConnection.mockResolvedValue({ ok: true });
    getGeminiStatus.mockReset();
    setGeminiApiKey.mockReset();
    removeGeminiApiKey.mockReset();
    testGeminiConnection.mockReset();
    getMusicProviders.mockReset();
    selectMusicProvider.mockReset();
    getGeminiStatus.mockResolvedValue({
      configured: true,
      source: "stored",
      secureStorageAvailable: true,
    });
    setGeminiApiKey.mockResolvedValue({
      configured: true,
      source: "stored",
      secureStorageAvailable: true,
    });
    removeGeminiApiKey.mockResolvedValue({
      configured: false,
      source: "none",
      secureStorageAvailable: true,
    });
    testGeminiConnection.mockResolvedValue({ ok: true });
    getMusicProviders.mockResolvedValue(MUSIC_PROVIDERS);

    const { registerSettingsIpcHandlers } = await import("./registerSettingsIpcHandlers");
    registerSettingsIpcHandlers(
      trustedWindow,
      {
        getStatus: getElevenLabsStatus,
        setApiKey: setElevenLabsApiKey,
        removeApiKey: removeElevenLabsApiKey,
        testConnection: testElevenLabsConnection,
      } as never,
      {
        getStatus,
        setConfig,
        removeConfig,
        testConnection,
      } as never,
      {
        getStatus: getGeminiStatus,
        setApiKey: setGeminiApiKey,
        removeApiKey: removeGeminiApiKey,
        testConnection: testGeminiConnection,
      } as never,
      { getStatus: getAceMusicStatus, setApiKey: setAceMusicApiKey } as never,
      { getStatus: getMurekaStatus, setApiKey: setMurekaApiKey } as never,
      { getStatus: getCodexStatus, connect: connectCodex, disconnect: disconnectCodex } as never,
      { getStatus: getAnthropicStatus, setApiKey: setAnthropicApiKey } as never,
      { select: selectChatProvider } as never,
      {
        getStatus: getProjectsFolder,
        choose: chooseProjectsFolder,
        reset: resetProjectsFolder,
      } as never,
      { get: getAppearance, set: setAppearance } as never,
      {} as never,
    );
  });

  it("rejects untrusted renderer invocations", async () => {
    rejectUntrusted(trustedWindow);
    const handler = handlers.get(IPC_CHANNELS.settingsGetOpenAi);
    expect(handler).toBeTypeOf("function");

    await expect(async () => handler?.({}, {})).rejects.toThrow(
      /untrusted renderer/i,
    );
    expect(getStatus).not.toHaveBeenCalled();
  });

  it("returns OpenAI status without exposing an API key", async () => {
    trustedWindow.mockReturnValue(projectWindow());
    const handler = handlers.get(IPC_CHANNELS.settingsGetOpenAi);

    await expect(handler?.({}, {})).resolves.toEqual({
      configured: true,
      source: "stored",
      secureStorageAvailable: true,
      baseURL: DEFAULT_OPENAI_BASE_URL,
      model: DEFAULT_OPENAI_MODEL,
      customBaseUrl: false,
    });
  });

  it("validates strict OpenAI set input at the service boundary", async () => {
    trustedWindow.mockReturnValue(projectWindow());
    setConfig.mockRejectedValue(new Error("Invalid input."));
    const handler = handlers.get(IPC_CHANNELS.settingsSetOpenAi);

    await expect(
      handler?.({}, { apiKey: "sk-test", extra: "nope" }),
    ).rejects.toThrow(/invalid input/i);
    expect(setConfig).toHaveBeenCalledWith({ apiKey: "sk-test", extra: "nope" });
  });

  it("rejects untrusted ElevenLabs status reads", async () => {
    rejectUntrusted(trustedWindow);
    const handler = handlers.get(IPC_CHANNELS.settingsGetElevenLabs);

    await expect(async () => handler?.({}, {})).rejects.toThrow(
      /untrusted renderer/i,
    );
    expect(getElevenLabsStatus).not.toHaveBeenCalled();
  });

  it("returns ElevenLabs status without an API key", async () => {
    trustedWindow.mockReturnValue(projectWindow());
    const handler = handlers.get(IPC_CHANNELS.settingsGetElevenLabs);

    await expect(handler?.({}, {})).resolves.toEqual(ELEVENLABS_STATUS);
  });

  it("reads and saves the ACE Music key", async () => {
    trustedWindow.mockReturnValue(projectWindow());
    getAceMusicStatus.mockResolvedValue(ELEVENLABS_STATUS);
    setAceMusicApiKey.mockResolvedValue(ELEVENLABS_STATUS);

    await expect(handlers.get(IPC_CHANNELS.settingsGetAceMusic)?.({})).resolves.toEqual(
      ELEVENLABS_STATUS,
    );
    await handlers.get(IPC_CHANNELS.settingsSetAceMusic)?.({}, "ace-test");
    expect(setAceMusicApiKey).toHaveBeenCalledExactlyOnceWith("ace-test");
  });

  it("connects and disconnects Codex", async () => {
    connectCodex.mockResolvedValue({ configured: true });
    disconnectCodex.mockResolvedValue({ configured: false });
    await expect(handlers.get(IPC_CHANNELS.settingsConnectCodex)?.({})).resolves.toEqual({ configured: true });
    await expect(handlers.get(IPC_CHANNELS.settingsDisconnectCodex)?.({})).resolves.toEqual({ configured: false });
    expect(trustedWindow).toHaveBeenCalledTimes(2);
  });

  it("reads and saves the Mureka key", async () => {
    trustedWindow.mockReturnValue(projectWindow());
    getMurekaStatus.mockResolvedValue(ELEVENLABS_STATUS);
    setMurekaApiKey.mockResolvedValue(ELEVENLABS_STATUS);

    await expect(handlers.get(IPC_CHANNELS.settingsGetMureka)?.({})).resolves.toEqual(
      ELEVENLABS_STATUS,
    );
    await handlers.get(IPC_CHANNELS.settingsSetMureka)?.({}, "mureka-test");
    expect(setMurekaApiKey).toHaveBeenCalledExactlyOnceWith("mureka-test");
  });

  it("forwards ElevenLabs key changes and connection tests", async () => {
    trustedWindow.mockReturnValue(projectWindow());

    await expect(
      handlers.get(IPC_CHANNELS.settingsSetElevenLabs)?.({}, "xi-test"),
    ).resolves.toEqual(ELEVENLABS_STATUS);
    await expect(
      handlers.get(IPC_CHANNELS.settingsRemoveElevenLabs)?.({}, {}),
    ).resolves.toEqual({
      configured: false,
      source: "none",
      secureStorageAvailable: true,
    });
    await expect(
      handlers.get(IPC_CHANNELS.settingsTestElevenLabs)?.({}, {}),
    ).resolves.toEqual({ ok: true });

    expect(setElevenLabsApiKey).toHaveBeenCalledWith("xi-test");
    expect(removeElevenLabsApiKey).toHaveBeenCalledOnce();
    expect(testElevenLabsConnection).toHaveBeenCalledOnce();
  });

  it("returns Gemini status without an API key", async () => {
    trustedWindow.mockReturnValue(projectWindow());
    const handler = handlers.get(IPC_CHANNELS.settingsGetGemini);

    await expect(handler?.({}, {})).resolves.toEqual({
      configured: true,
      source: "stored",
      secureStorageAvailable: true,
    });
  });

  it("forwards Gemini key changes and persists the music provider", async () => {
    trustedWindow.mockReturnValue(projectWindow());

    await expect(
      handlers.get(IPC_CHANNELS.settingsSetGemini)?.({}, "gem-test"),
    ).resolves.toMatchObject({ configured: true, source: "stored" });
    await expect(
      handlers.get(IPC_CHANNELS.settingsTestGemini)?.({}, {}),
    ).resolves.toEqual({ ok: true });
    await expect(
      handlers.get(IPC_CHANNELS.settingsSetMusicProvider)?.({}, "lyria"),
    ).resolves.toEqual(MUSIC_PROVIDERS);

    expect(setGeminiApiKey).toHaveBeenCalledWith("gem-test");
    expect(testGeminiConnection).toHaveBeenCalledOnce();
    expect(selectMusicProvider).toHaveBeenCalledWith("lyria");
    await expect(
      handlers.get(IPC_CHANNELS.settingsGetMusicProvider)?.({}),
    ).resolves.toEqual(MUSIC_PROVIDERS);
  });

  it("saves only a chat model of a provider it knows", async () => {
    trustedWindow.mockReturnValue(projectWindow());
    selectChatProvider.mockResolvedValue({ providerId: "anthropic" });
    const handler = handlers.get(IPC_CHANNELS.settingsSetChatModel)!;
    const choice = { providerId: "anthropic", modelId: "claude-opus-5-6" };

    await expect(handler({}, choice)).resolves.toEqual({ providerId: "anthropic" });
    expect(() => handler({}, { ...choice, providerId: "nope" })).toThrow();
    expect(() => handler({}, { providerId: "anthropic" })).toThrow();
    expect(() => handler({}, { ...choice, effort: "nope" })).toThrow();
    expect(selectChatProvider).toHaveBeenCalledExactlyOnceWith(choice);
  });

  it("keeps the Claude key apart from the Gemini one", async () => {
    trustedWindow.mockReturnValue(projectWindow());
    setGeminiApiKey.mockClear();
    await handlers.get(IPC_CHANNELS.settingsSetAnthropic)!({}, "sk-ant-test");
    expect(setAnthropicApiKey).toHaveBeenCalledExactlyOnceWith("sk-ant-test");
    expect(setGeminiApiKey).not.toHaveBeenCalled();
  });

  it("reads the appearance and sets only one it offers", () => {
    trustedWindow.mockReturnValue(projectWindow());
    getAppearance.mockReturnValue("system");
    const set = handlers.get(IPC_CHANNELS.settingsSetAppearance)!;

    expect(handlers.get(IPC_CHANNELS.settingsGetAppearance)!({})).toBe("system");
    set({}, "light");
    expect(() => set({}, "sepia")).toThrow();
    expect(setAppearance).toHaveBeenCalledExactlyOnceWith("light");
  });

  it("reads the interface size and sets only a size it offers", () => {
    const setZoomFactor = vi.fn();
    trustedWindow.mockReturnValue(
      projectWindow({ webContents: { getZoomFactor: () => 1.1, setZoomFactor } }),
    );
    const set = handlers.get(IPC_CHANNELS.settingsSetInterfaceSize)!;

    expect(handlers.get(IPC_CHANNELS.settingsGetInterfaceSize)!({})).toBe(110);
    set({}, 125);
    expect(() => set({}, 1000)).toThrow();
    expect(setZoomFactor).toHaveBeenCalledExactlyOnceWith(1.25);
  });

  it("reads, changes and resets the projects folder for the trusted window only", async () => {
    const window = { isDestroyed: () => false };
    trustedWindow.mockReturnValue(projectWindow({ browserWindow: window }));
    const chosen = { path: "/Songs", isDefault: false };
    const original = { path: "/Music/Composer", isDefault: true };
    getProjectsFolder.mockResolvedValue(original);
    chooseProjectsFolder.mockResolvedValue(chosen);
    resetProjectsFolder.mockResolvedValue(original);

    const channels = [
      [IPC_CHANNELS.settingsGetProjectsFolder, original],
      [IPC_CHANNELS.settingsChooseProjectsFolder, chosen],
      [IPC_CHANNELS.settingsResetProjectsFolder, original],
    ] as const;
    for (const [channel, status] of channels) {
      await expect(handlers.get(channel)?.({})).resolves.toEqual(status);
    }
    expect(chooseProjectsFolder).toHaveBeenCalledExactlyOnceWith(window);

    rejectUntrusted(trustedWindow);
    for (const [channel] of channels) {
      expect(() => handlers.get(channel)?.({})).toThrow(/untrusted renderer/i);
    }
    expect(resetProjectsFolder).toHaveBeenCalledOnce();
  });
});

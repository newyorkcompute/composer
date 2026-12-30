import { vi } from "vitest";
import type { ComposerDesktopApi } from "../shared/ipc";
import { DEFAULT_OPENAI_BASE_URL } from "../shared/openai-settings";
import { DEFAULT_OPENAI_MODEL } from "@composer/assistant/chat-models";

export const NO_KEY = {
  configured: false,
  source: "none",
  secureStorageAvailable: true,
} as const;

export const STORED_KEY = {
  configured: true,
  source: "stored",
  secureStorageAvailable: true,
} as const;

type Overrides = {
  [Group in keyof ComposerDesktopApi]?: Partial<ComposerDesktopApi[Group]>;
};

/** A fake of everything the preload script puts on `window.composer`. */
export function mockComposerApi(overrides: Overrides = {}): ComposerDesktopApi {
  const api: ComposerDesktopApi = {
    agent: {
      stream: vi.fn(),
      abort: vi.fn(),
      status: vi.fn().mockResolvedValue({ providerId: "openai", configured: true }),
      onChunk: vi.fn(() => () => undefined),
    },
    credits: {
      get: vi.fn().mockResolvedValue(null),
      setPayment: vi.fn(),
      onChange: vi.fn(() => () => undefined),
    },
    dictation: { transcribe: vi.fn() },
    feedback: { send: vi.fn() },
    music: {
      generate: vi.fn(),
      inpaint: vi.fn(),
      extend: vi.fn(),
      generateWithReference: vi.fn(),
      addLayer: vi.fn(),
      listen: vi.fn(),
      separateStems: vi.fn(),
      stemModelFile: vi.fn(),
      isStemModelSaved: vi.fn(),
      downloadStemModel: vi.fn(),
      onStemModelProgress: vi.fn(() => () => undefined),
      plan: vi.fn(),
      cancel: vi.fn(),
      onProgress: vi.fn(() => () => undefined),
      finetunes: {
        list: vi.fn(),
        get: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
        getSelection: vi.fn(),
        setSelection: vi.fn(),
        clearSelection: vi.fn(),
        cancel: vi.fn(),
      },
    },
    settings: {
      getAppearance: vi.fn().mockResolvedValue("dark"),
      setAppearance: vi.fn(),
      isWelcomeDue: vi.fn().mockResolvedValue(false),
      finishWelcome: vi.fn().mockResolvedValue(undefined),
      getInterfaceSize: vi.fn().mockResolvedValue(100),
      setInterfaceSize: vi.fn(),
      getProjectsFolder: vi.fn().mockResolvedValue({ path: "/Music/Composer", isDefault: true }),
      chooseProjectsFolder: vi.fn(),
      resetProjectsFolder: vi.fn(),
      setChatModel: vi.fn(),
      getAnthropic: vi.fn().mockResolvedValue(NO_KEY),
      setAnthropic: vi.fn(),
      removeAnthropic: vi.fn(),
      testAnthropic: vi.fn(),
      getOpenAi: vi.fn().mockResolvedValue({
        configured: true,
        source: "stored",
        secureStorageAvailable: true,
        baseURL: DEFAULT_OPENAI_BASE_URL,
        model: DEFAULT_OPENAI_MODEL,
        customBaseUrl: false,
      }),
      setOpenAi: vi.fn(),
      removeOpenAi: vi.fn(),
      testOpenAi: vi.fn(),
      getElevenLabs: vi.fn().mockResolvedValue(NO_KEY),
      setElevenLabs: vi.fn(),
      removeElevenLabs: vi.fn(),
      testElevenLabs: vi.fn(),
      getAceMusic: vi.fn().mockResolvedValue(NO_KEY),
      setAceMusic: vi.fn(),
      removeAceMusic: vi.fn(),
      testAceMusic: vi.fn(),
      getGemini: vi.fn().mockResolvedValue(NO_KEY),
      setGemini: vi.fn(),
      removeGemini: vi.fn(),
      testGemini: vi.fn(),
      getMusicProvider: vi.fn().mockResolvedValue({
        activeProviderId: "lyria",
        configuredProviderIds: ["lyria"],
      }),
      setMusicProvider: vi.fn(),
    },
    chatGpt: {
      getStatus: vi.fn().mockResolvedValue({ isAvailable: true, email: null, previousEmail: null }),
      signIn: vi.fn(),
      cancelSignIn: vi.fn(),
      signOut: vi.fn(),
      openUsage: vi.fn(),
      onChange: vi.fn(() => () => undefined),
    },
    reports: {
      isEnabled: vi.fn().mockResolvedValue(true),
      setEnabled: vi.fn(),
      error: vi.fn().mockResolvedValue(undefined),
    },
    account: {
      getStatus: vi.fn().mockResolvedValue({ isAvailable: false, email: null }),
      getPicture: vi.fn().mockResolvedValue(null),
      signIn: vi.fn(),
      signOut: vi.fn(),
      onChange: vi.fn(() => () => undefined),
    },
    updates: {
      getStatus: vi.fn().mockResolvedValue({ kind: "none" }),
      install: vi.fn(),
      onChange: vi.fn(() => () => undefined),
    },
    nativeEngine: {
      getSetting: vi.fn().mockResolvedValue({ isAvailable: false, isEnabled: false }),
      setEnabled: vi.fn(),
      start: vi.fn(),
      send: vi.fn(),
      onStatus: vi.fn(() => () => undefined),
      onPlugin: vi.fn(),
      listPlugins: vi.fn(async () => []),
      listSerumPresets: vi.fn(async () => []),
      readSerumPreset: vi.fn(),
      startOffline: vi.fn(),
      sendOffline: vi.fn(),
      stopOffline: vi.fn(),
      onExit: vi.fn(() => () => undefined),
    },
    projects: {
      open: vi.fn(),
      save: vi.fn(),
      saveAs: vi.fn(),
      startNew: vi.fn(),
      getGeneration: vi.fn().mockResolvedValue({
        projectGeneration: 1,
        viewState: { browserOpen: true },
      }),
      autosave: vi.fn().mockResolvedValue({ isInProject: false }),
      loadRecovery: vi.fn().mockResolvedValue(null),
      setDirty: vi.fn().mockResolvedValue(undefined),
      setViewState: vi.fn().mockResolvedValue(undefined),
      syncPreviewManifest: vi.fn().mockResolvedValue(undefined),
      clearPreviewManifest: vi.fn().mockResolvedValue(undefined),
      rejectPreviewManifest: vi.fn().mockResolvedValue(undefined),
      confirmDiscard: vi.fn().mockResolvedValue(true),
    },
    files: {
      importMidi: vi.fn(),
      importAudio: vi.fn(),
      importAudioData: vi.fn(),
      deleteStagedAsset: vi.fn().mockResolvedValue(undefined),
      exportMidi: vi.fn(),
      exportSong: vi.fn(),
      exportWavStems: vi.fn(),
    },
    library: {
      listRoots: vi.fn(),
      addRoot: vi.fn(),
      removeRoot: vi.fn(),
      listEntries: vi.fn(),
      onScanProgress: vi.fn(() => () => undefined),
      listGenerated: vi.fn().mockResolvedValue([]),
      onGeneratedChanged: vi.fn(() => () => undefined),
      readFile: vi.fn(),
      importEntry: vi.fn(),
    },
    splice: {
      status: vi.fn(async () => ({ connected: false })),
      connect: vi.fn(),
      cancelConnect: vi.fn(),
      disconnect: vi.fn(async () => ({ connected: false })),
      search: vi.fn(),
      openPage: vi.fn(),
      importSound: vi.fn(),
    },
    app: {
      onMenuCommand: vi.fn(() => () => undefined),
      setHistoryState: vi.fn().mockResolvedValue(undefined),
      onProjectOpened: vi.fn(() => () => undefined),
      onPreviewDiscardedByMain: vi.fn(() => () => undefined),
      onVersionRestored: vi.fn(() => () => undefined),
      onSaveBeforeClose: vi.fn(() => () => undefined),
      onAutosaveRequested: vi.fn(() => () => undefined),
      respondToAutosave: vi.fn(),
      respondToClose: vi.fn(),
    },
    chat: {
      load: vi.fn(),
      save: vi.fn(),
      saveCheckpoint: vi.fn(),
      loadCheckpoint: vi.fn(),
      onSpend: vi.fn(() => () => undefined),
    },
    mcp: {
      status: vi.fn().mockResolvedValue({
        running: true,
        url: "http://127.0.0.1:47321/mcp",
      }),
      setReady: vi.fn(),
      onToolCall: vi.fn(() => () => undefined),
      complete: vi.fn(),
    },
  };
  for (const [group, methods] of Object.entries(overrides)) {
    Object.assign(api[group as keyof ComposerDesktopApi], methods);
  }
  return api;
}

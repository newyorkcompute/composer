// @vitest-environment jsdom
import type { MusicProviderStatus } from "../../shared/music-provider";
import "../../test/setup-react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComposerDesktopApi } from "../../shared/ipc";
import {
  getMusicProviderSelectionSnapshot,
  loadMusicProviderSelection,
  refreshMusicProviderSelection,
  resetMusicProviderSelectionForTest,
  selectMusicProvider,
  subscribeMusicProviderSelection,
} from "./music-provider-selection";

function createComposerMock(): ComposerDesktopApi {
  return {
    version: "test",
    agent: {
      stream: vi.fn(),
      abort: vi.fn(),
      status: vi.fn(),
      onChunk: vi.fn(() => () => undefined),
    },
    music: {
      generate: vi.fn(),
      inpaint: vi.fn(),
      extend: vi.fn(),
      generateWithReference: vi.fn(),
      addLayer: vi.fn(),
      listen: vi.fn(),
      separateStems: vi.fn(),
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
      getInterfaceSize: vi.fn().mockResolvedValue(100),
      setInterfaceSize: vi.fn(),
      getProjectsFolder: vi.fn().mockResolvedValue({ path: "/Music/Composer", isDefault: true }),
      chooseProjectsFolder: vi.fn(),
      resetProjectsFolder: vi.fn(),
      setChatModel: vi.fn(),
      getAnthropic: vi.fn(),
      setAnthropic: vi.fn(),
      removeAnthropic: vi.fn(),
      testAnthropic: vi.fn(),
      getOpenAi: vi.fn(),
      setOpenAi: vi.fn(),
      removeOpenAi: vi.fn(),
      testOpenAi: vi.fn(),
      getElevenLabs: vi.fn().mockResolvedValue({
        configured: true,
        source: "stored",
        secureStorageAvailable: true,
      }),
      setElevenLabs: vi.fn(),
      removeElevenLabs: vi.fn(),
      testElevenLabs: vi.fn(),
      getGemini: vi.fn().mockResolvedValue({
        configured: false,
        source: "none",
        secureStorageAvailable: true,
      }),
      setGemini: vi.fn(),
      removeGemini: vi.fn(),
      testGemini: vi.fn(),
      getMusicProvider: vi.fn().mockResolvedValue({
        activeProviderId: "elevenlabs",
      }),
      setMusicProvider: vi.fn().mockResolvedValue({
        activeProviderId: "lyria",
      }),
    },
    nativeEngine: {
      getSetting: vi.fn().mockResolvedValue({ isAvailable: false, isEnabled: false }),
      setEnabled: vi.fn(),
      start: vi.fn(),
      send: vi.fn(),
      onStatus: vi.fn(() => () => undefined),
      onPlugin: vi.fn(),
      listPlugins: vi.fn(async () => []),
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
      getGeneration: vi.fn(),
      autosave: vi.fn(),
      loadRecovery: vi.fn(),
      setDirty: vi.fn(),
      setViewState: vi.fn(),
      syncPreviewManifest: vi.fn(),
      clearPreviewManifest: vi.fn(),
      rejectPreviewManifest: vi.fn(),
      confirmDiscard: vi.fn(),
    },
    files: {
      importMidi: vi.fn(),
      importAudio: vi.fn(),
      importAudioData: vi.fn(),
      deleteStagedAsset: vi.fn(),
      exportMidi: vi.fn(),
      exportWav: vi.fn(),
      exportWavStems: vi.fn(),
    },
    library: {
      listRoots: vi.fn(),
      addRoot: vi.fn(),
      removeRoot: vi.fn(),
      listEntries: vi.fn(),
      onScanProgress: vi.fn(() => () => undefined),
      readFile: vi.fn(),
      importEntry: vi.fn(),
    },
    app: {
      onMenuCommand: vi.fn(() => () => undefined),
      setHistoryState: vi.fn(),
      onProjectOpened: vi.fn(() => () => undefined),
      onPreviewDiscardedByMain: vi.fn(() => () => undefined),
      onSaveBeforeClose: vi.fn(() => () => undefined),
      respondToClose: vi.fn(),
    },
    chat: {
      load: vi.fn(),
      save: vi.fn(),
      saveCheckpoint: vi.fn(),
      loadCheckpoint: vi.fn(),
    },
    mcp: {
      status: vi.fn(),
      setReady: vi.fn(),
      onToolCall: vi.fn(() => () => undefined),
      complete: vi.fn(),
    },
  };
}

describe("music-provider-selection", () => {
  beforeEach(() => {
    resetMusicProviderSelectionForTest();
    window.composer = createComposerMock();
  });

  afterEach(() => {
    resetMusicProviderSelectionForTest();
  });

  it("loads provider and configured flags from settings", async () => {
    await loadMusicProviderSelection();

    expect(window.composer.settings.getMusicProvider).toHaveBeenCalled();
    expect(window.composer.settings.getElevenLabs).toHaveBeenCalled();
    expect(window.composer.settings.getGemini).toHaveBeenCalled();
    expect(getMusicProviderSelectionSnapshot()).toMatchObject({
      activeProviderId: "elevenlabs",
      elevenLabsConfigured: true,
      lyriaConfigured: false,
      hasLoaded: true,
      settingsAvailable: true,
      error: null,
    });
  });

  it("selects a provider via IPC and updates the snapshot", async () => {
    await loadMusicProviderSelection();

    await selectMusicProvider("lyria");

    expect(window.composer.settings.setMusicProvider).toHaveBeenCalledWith(
      "lyria",
    );
    expect(getMusicProviderSelectionSnapshot().activeProviderId).toBe("lyria");
  });

  it("saves the active provider when the user picks it", async () => {
    await loadMusicProviderSelection();

    await selectMusicProvider("elevenlabs");

    expect(window.composer.settings.setMusicProvider).toHaveBeenCalledWith(
      "elevenlabs",
    );
  });

  it("still shows the active provider when the other key can't be read", async () => {
    vi.mocked(window.composer.settings.getMusicProvider).mockResolvedValue({
      activeProviderId: "lyria",
      configuredProviderIds: ["lyria"],
    });
    vi.mocked(window.composer.settings.getElevenLabs).mockRejectedValue(
      new Error("could not be decrypted"),
    );
    vi.mocked(window.composer.settings.getGemini).mockResolvedValue({
      configured: true,
      source: "stored",
      secureStorageAvailable: true,
    });

    await loadMusicProviderSelection();

    expect(getMusicProviderSelectionSnapshot()).toMatchObject({
      activeProviderId: "lyria",
      elevenLabsConfigured: false,
      lyriaConfigured: true,
      error: null,
    });
  });

  it("notifies subscribers when the active provider changes", async () => {
    const listener = vi.fn();
    subscribeMusicProviderSelection(listener);
    await loadMusicProviderSelection();
    listener.mockClear();

    await selectMusicProvider("lyria");

    expect(listener).toHaveBeenCalled();
    expect(getMusicProviderSelectionSnapshot().activeProviderId).toBe("lyria");
  });

  it("defaults safely when composer settings is missing", async () => {
    // @ts-expect-error test harness
    window.composer = undefined;

    await expect(loadMusicProviderSelection()).resolves.toBeUndefined();
    expect(getMusicProviderSelectionSnapshot()).toMatchObject({
      activeProviderId: "elevenlabs",
      elevenLabsConfigured: false,
      lyriaConfigured: false,
      hasLoaded: true,
      settingsAvailable: false,
    });
    await expect(selectMusicProvider("lyria")).resolves.toBeUndefined();
  });

  it("refresh reloads configured flags", async () => {
    await loadMusicProviderSelection();
    vi.mocked(window.composer.settings.getGemini).mockResolvedValueOnce({
      configured: true,
      source: "stored",
      secureStorageAvailable: true,
    });

    await refreshMusicProviderSelection();

    expect(getMusicProviderSelectionSnapshot().lyriaConfigured).toBe(true);
  });

  it("surfaces load errors", async () => {
    vi.mocked(window.composer.settings.getMusicProvider).mockRejectedValueOnce(
      new Error("Load failed."),
    );

    await loadMusicProviderSelection();

    expect(getMusicProviderSelectionSnapshot()).toMatchObject({
      hasLoaded: true,
      error: "Load failed.",
    });
  });

  it("does not let an in-flight load overwrite a newer selection", async () => {
    let resolveProvider:
      | ((value: MusicProviderStatus) => void)
      | undefined;
    let providerReads = 0;
    vi.mocked(window.composer.settings.getMusicProvider).mockImplementation(
      () => {
        providerReads += 1;
        if (providerReads === 1) {
          return new Promise((resolve) => {
            resolveProvider = resolve;
          });
        }
        return Promise.resolve({
          activeProviderId: "lyria" as const,
          configuredProviderIds: [],
        });
      },
    );

    const load = loadMusicProviderSelection();
    await selectMusicProvider("lyria");
    resolveProvider?.({
      activeProviderId: "elevenlabs",
      configuredProviderIds: [],
    });
    await load;

    expect(getMusicProviderSelectionSnapshot()).toMatchObject({
      activeProviderId: "lyria",
      isLoading: false,
      isSelecting: false,
      hasLoaded: true,
    });
  });

  it("surfaces select errors", async () => {
    await loadMusicProviderSelection();
    vi.mocked(window.composer.settings.setMusicProvider).mockRejectedValueOnce(
      new Error("Select failed."),
    );

    await selectMusicProvider("lyria");

    expect(getMusicProviderSelectionSnapshot()).toMatchObject({
      activeProviderId: "elevenlabs",
      error: "Select failed.",
      isSelecting: false,
    });
  });
});
// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComposerDesktopApi } from "../../shared/ipc";
import {
  refreshMusicProviderSelection,
  resetMusicProviderSelectionForTest,
} from "./music-provider-selection";
import { useMusicProviderSelection } from "./useMusicProviderSelection";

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
      setMusicProvider: vi.fn().mockImplementation(async (providerId) => ({
        activeProviderId: providerId,
      })),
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

describe("useMusicProviderSelection", () => {
  beforeEach(() => {
    resetMusicProviderSelectionForTest();
    window.composer = createComposerMock();
  });

  afterEach(() => {
    resetMusicProviderSelectionForTest();
  });

  it("loads provider state on mount", async () => {
    const { result } = renderHook(() => useMusicProviderSelection());

    await waitFor(() => {
      expect(result.current.hasLoaded).toBe(true);
    });
    expect(result.current.activeProviderId).toBe("elevenlabs");
  });

  it("keeps two hook instances in sync", async () => {
    const first = renderHook(() => useMusicProviderSelection());
    const second = renderHook(() => useMusicProviderSelection());

    await waitFor(() => {
      expect(first.result.current.hasLoaded).toBe(true);
    });

    await act(async () => {
      await first.result.current.selectProvider("lyria");
    });

    await waitFor(() => {
      expect(second.result.current.activeProviderId).toBe("lyria");
    });
    expect(window.composer.settings.setMusicProvider).toHaveBeenCalledWith(
      "lyria",
    );
  });

  it("refreshes configured flags", async () => {
    const { result } = renderHook(() => useMusicProviderSelection());

    await waitFor(() => {
      expect(result.current.hasLoaded).toBe(true);
    });

    vi.mocked(window.composer.settings.getGemini).mockResolvedValueOnce({
      configured: true,
      source: "stored",
      secureStorageAvailable: true,
    });

    await act(async () => {
      await refreshMusicProviderSelection();
    });

    await waitFor(() => {
      expect(result.current.lyriaConfigured).toBe(true);
    });
  });

  it("defaults when composer settings is unavailable", async () => {
    // @ts-expect-error test harness
    window.composer = undefined;

    const { result } = renderHook(() => useMusicProviderSelection());

    await waitFor(() => {
      expect(result.current.hasLoaded).toBe(true);
    });
    expect(result.current.activeProviderId).toBe("elevenlabs");
    expect(result.current.elevenLabsConfigured).toBe(false);
  });
});
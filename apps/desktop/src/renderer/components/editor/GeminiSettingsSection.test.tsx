// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ComposerDesktopApi } from "../../../shared/ipc";
import { resetMusicProviderSelectionForTest } from "@/hooks/music-provider-selection";
import { GeminiSettingsSection } from "./GeminiSettingsSection";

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
      setGemini: vi.fn().mockResolvedValue({
        configured: true,
        source: "stored",
        secureStorageAvailable: true,
      }),
      removeGemini: vi.fn(),
      testGemini: vi.fn(),
      getMusicProvider: vi.fn().mockResolvedValue({
        activeProviderId: "elevenlabs",
      }),
      setMusicProvider: vi.fn(),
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

describe("GeminiSettingsSection", () => {
  beforeEach(() => {
    resetMusicProviderSelectionForTest();
    window.composer = createComposerMock();
  });

  it("shows not configured when no key is present", async () => {
    render(<GeminiSettingsSection />);
    await userEvent.click(screen.getByRole("button", { name: "Google Gemini and Lyria" }));

    await waitFor(() => {
      expect(screen.getByText("No key")).toBeInTheDocument();
    });
    expect(screen.getByLabelText("API key")).toHaveAttribute(
      "placeholder",
      "Paste your Gemini API key",
    );
  });

  it("shows saved securely when a stored key is configured", async () => {
    vi.mocked(window.composer.settings.getGemini).mockResolvedValue({
      configured: true,
      source: "stored",
      secureStorageAvailable: true,
    });
    render(<GeminiSettingsSection />);
    await userEvent.click(screen.getByRole("button", { name: "Google Gemini and Lyria" }));

    await screen.findByText("Key saved");
    expect(
      screen.getByRole("button", { name: "Test connection" }),
    ).not.toBeDisabled();
  });

  it("saves, tests and removes a key, and shows why a step failed", async () => {
    const onKeyChange = vi.fn();
    const { settings } = window.composer;
    render(<GeminiSettingsSection onKeyChange={onKeyChange} />);
    await userEvent.click(screen.getByRole("button", { name: "Google Gemini and Lyria" }));
    await screen.findByText("No key");

    await userEvent.type(screen.getByLabelText("API key"), " gem-key ");
    await userEvent.click(screen.getByRole("button", { name: "Save key" }));
    expect(await screen.findByText(/API key saved/)).toBeInTheDocument();
    expect(settings.setGemini).toHaveBeenCalledWith("gem-key");
    expect(screen.getByLabelText("API key")).toHaveValue("");
    expect(onKeyChange).toHaveBeenCalledOnce();

    vi.mocked(settings.testGemini).mockRejectedValue(new Error("Gemini API returned HTTP 400."));
    await userEvent.click(screen.getByRole("button", { name: "Test connection" }));
    expect(await screen.findByText("Gemini API returned HTTP 400.")).toBeInTheDocument();

    vi.mocked(settings.removeGemini).mockResolvedValue({
      configured: false,
      source: "none",
      secureStorageAvailable: true,
    });
    await userEvent.click(screen.getByRole("button", { name: "Remove key" }));
    expect(await screen.findByText("Saved API key removed.")).toBeInTheDocument();
    expect(onKeyChange).toHaveBeenCalledTimes(2);
  });
});

// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_OPENAI_BASE_URL,
  DEFAULT_OPENAI_MODEL,
} from "../../../shared/openai-settings";
import type { ComposerDesktopApi } from "../../../shared/ipc";
import { OpenAiSettingsSection } from "./OpenAiSettingsSection";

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
      getOpenAi: vi.fn().mockResolvedValue({
        configured: false,
        source: "none",
        secureStorageAvailable: true,
        baseURL: DEFAULT_OPENAI_BASE_URL,
        model: DEFAULT_OPENAI_MODEL,
        customBaseUrl: false,
      }),
      setOpenAi: vi.fn().mockResolvedValue({
        configured: true,
        source: "stored",
        secureStorageAvailable: true,
        baseURL: DEFAULT_OPENAI_BASE_URL,
        model: DEFAULT_OPENAI_MODEL,
        customBaseUrl: false,
      }),
      removeOpenAi: vi.fn().mockResolvedValue({
        configured: false,
        source: "none",
        secureStorageAvailable: true,
        baseURL: DEFAULT_OPENAI_BASE_URL,
        model: DEFAULT_OPENAI_MODEL,
        customBaseUrl: false,
      }),
      testOpenAi: vi.fn().mockResolvedValue({ ok: true }),
      getElevenLabs: vi.fn(),
      setElevenLabs: vi.fn(),
      removeElevenLabs: vi.fn(),
      testElevenLabs: vi.fn(),
      getGemini: vi.fn(),
      setGemini: vi.fn(),
      removeGemini: vi.fn(),
      testGemini: vi.fn(),
      getMusicProvider: vi.fn(),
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

describe("OpenAiSettingsSection", () => {
  beforeEach(() => {
    window.composer = createComposerMock();
  });

  it("loads status without displaying a stored key", async () => {
    render(<OpenAiSettingsSection />);
    await userEvent.click(screen.getByRole("button", { name: "OpenAI" }));

    await waitFor(() => {
      expect(screen.getByText("No key")).toBeInTheDocument();
    });
    expect(screen.queryByDisplayValue(/sk-/)).not.toBeInTheDocument();
  });

  it("does not notify configured change on initial load", async () => {
    const onChange = vi.fn();
    render(<OpenAiSettingsSection onKeyChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: "OpenAI" }));

    await screen.findByText("No key");
    expect(onChange).not.toHaveBeenCalled();
    expect(window.composer.settings.getOpenAi).toHaveBeenCalledTimes(1);
  });

  it("hydrates optional fields from status", async () => {
    vi.mocked(window.composer.settings.getOpenAi).mockResolvedValue({
      configured: true,
      source: "stored",
      secureStorageAvailable: true,
      baseURL: "https://proxy.example.com/v1",
      model: "stored-model",
      customBaseUrl: true,
    });
    render(<OpenAiSettingsSection />);
    await userEvent.click(screen.getByRole("button", { name: "OpenAI" }));

    await screen.findByText("Key saved");
    expect(screen.getByLabelText("Base URL (optional)")).toHaveValue(
      "https://proxy.example.com/v1",
    );
    expect(screen.getByLabelText("Model (optional)")).toHaveValue(
      "stored-model",
    );
  });

  it("saves a key and clears the input afterward", async () => {
    const user = userEvent.setup();
    render(<OpenAiSettingsSection />);
    await userEvent.click(screen.getByRole("button", { name: "OpenAI" }));
    await screen.findByText("No key");

    await user.type(screen.getByLabelText("API key"), "sk-test-key");
    await user.click(screen.getByRole("button", { name: "Save key" }));

    await waitFor(() => {
      expect(window.composer.settings.setOpenAi).toHaveBeenCalledWith({
        apiKey: "sk-test-key",
        baseURL: DEFAULT_OPENAI_BASE_URL,
        model: DEFAULT_OPENAI_MODEL,
      });
    });
    expect(screen.getByLabelText("API key")).toHaveValue("");
    expect(screen.queryByDisplayValue("sk-test-key")).not.toBeInTheDocument();
  });

  it("preserves custom endpoint and model when only the key is entered", async () => {
    vi.mocked(window.composer.settings.getOpenAi).mockResolvedValue({
      configured: true,
      source: "stored",
      secureStorageAvailable: true,
      baseURL: "https://proxy.example.com/v1",
      model: "stored-model",
      customBaseUrl: true,
    });
    const user = userEvent.setup();
    render(<OpenAiSettingsSection />);
    await userEvent.click(screen.getByRole("button", { name: "OpenAI" }));
    await screen.findByText("Key saved");

    await user.clear(screen.getByLabelText("Base URL (optional)"));
    await user.clear(screen.getByLabelText("Model (optional)"));
    await user.type(screen.getByLabelText("API key"), "sk-rotated");
    await user.click(screen.getByRole("button", { name: "Save key" }));

    await waitFor(() => {
      expect(window.composer.settings.setOpenAi).toHaveBeenCalledWith({
        apiKey: "sk-rotated",
      });
    });
  });

  it("notifies configured change only after a successful save changes source", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<OpenAiSettingsSection onKeyChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: "OpenAI" }));
    await screen.findByText("No key");

    await user.type(screen.getByLabelText("API key"), "sk-test-key");
    await user.click(screen.getByRole("button", { name: "Save key" }));

    await waitFor(() => {
      expect(onChange).toHaveBeenCalled();
    });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("hydrates env fallback after remove and shows the remove message", async () => {
    vi.mocked(window.composer.settings.getOpenAi).mockResolvedValue({
      configured: true,
      source: "stored",
      secureStorageAvailable: true,
      baseURL: "https://proxy.example.com/v1",
      model: "stored-model",
      customBaseUrl: true,
    });
    vi.mocked(window.composer.settings.removeOpenAi).mockResolvedValue({
      configured: true,
      source: "environment",
      secureStorageAvailable: true,
      baseURL: "https://env.example.com/v1",
      model: "env-model",
      customBaseUrl: true,
    });
    const user = userEvent.setup();
    render(<OpenAiSettingsSection />);
    await userEvent.click(screen.getByRole("button", { name: "OpenAI" }));
    await screen.findByText("Key saved");

    await user.click(screen.getByRole("button", { name: "Remove key" }));

    await waitFor(() => {
      expect(
        screen.getByText(
          "Saved key removed. Composer is using the development .env key.",
        ),
      ).toBeInTheDocument();
    });
    expect(screen.getByLabelText("Base URL (optional)")).toHaveValue(
      "https://env.example.com/v1",
    );
    expect(screen.getByLabelText("Model (optional)")).toHaveValue("env-model");
  });

  it("shows secure storage unavailable guidance", async () => {
    vi.mocked(window.composer.settings.getOpenAi).mockResolvedValue({
      configured: false,
      source: "none",
      secureStorageAvailable: false,
      baseURL: DEFAULT_OPENAI_BASE_URL,
      model: DEFAULT_OPENAI_MODEL,
      customBaseUrl: false,
    });
    render(<OpenAiSettingsSection />);
    await userEvent.click(screen.getByRole("button", { name: "OpenAI" }));

    await screen.findByText(/Secure operating-system storage is unavailable/i);
    expect(screen.getByRole("button", { name: "Save key" })).toBeDisabled();
  });

  it("surfaces safe errors from test connection", async () => {
    vi.mocked(window.composer.settings.getOpenAi).mockResolvedValue({
      configured: true,
      source: "stored",
      secureStorageAvailable: true,
      baseURL: DEFAULT_OPENAI_BASE_URL,
      model: DEFAULT_OPENAI_MODEL,
      customBaseUrl: false,
    });
    vi.mocked(window.composer.settings.testOpenAi).mockRejectedValue(
      new Error("OpenAI rejected the API key."),
    );
    const user = userEvent.setup();
    render(<OpenAiSettingsSection />);
    await userEvent.click(screen.getByRole("button", { name: "OpenAI" }));
    await screen.findByText("Key saved");

    await user.click(screen.getByRole("button", { name: "Test connection" }));

    await waitFor(() => {
      expect(
        screen.getByText("OpenAI rejected the API key."),
      ).toBeInTheDocument();
    });
  });

  it("surfaces save errors in live feedback", async () => {
    vi.mocked(window.composer.settings.setOpenAi).mockRejectedValue(
      new Error("Could not save API key."),
    );
    const user = userEvent.setup();
    render(<OpenAiSettingsSection />);
    await userEvent.click(screen.getByRole("button", { name: "OpenAI" }));
    await screen.findByText("No key");

    await user.type(screen.getByLabelText("API key"), "sk-test-key");
    await user.click(screen.getByRole("button", { name: "Save key" }));

    await waitFor(() => {
      expect(screen.getByText("Could not save API key.")).toBeInTheDocument();
    });
    expect(screen.getByRole("status")).toHaveTextContent("Could not save API key.");
  });
});

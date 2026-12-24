// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComposerDesktopApi } from "../../../shared/ipc";
import { resetMusicProviderSelectionForTest } from "@/hooks/music-provider-selection";
import { ChatMusicProviderPicker } from "./ChatMusicProviderPicker";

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
    },
    mcp: {
      status: vi.fn(),
      setReady: vi.fn(),
      onToolCall: vi.fn(() => () => undefined),
      complete: vi.fn(),
    },
  };
}

describe("ChatMusicProviderPicker", () => {
  beforeEach(() => {
    resetMusicProviderSelectionForTest();
    window.composer = createComposerMock();
  });

  afterEach(() => {
    resetMusicProviderSelectionForTest();
  });

  it("exposes the music provider combobox", async () => {
    render(<ChatMusicProviderPicker />);

    expect(
      await screen.findByRole("combobox", { name: "Music provider" }),
    ).toBeInTheDocument();
  });

  it("calls setMusicProvider when the value changes", async () => {
    const user = userEvent.setup();
    render(<ChatMusicProviderPicker />);

    const trigger = await screen.findByRole("combobox", {
      name: "Music provider",
    });
    await user.click(trigger);
    await user.click(screen.getByRole("option", { name: "Lyria" }));

    expect(window.composer.settings.setMusicProvider).toHaveBeenCalledWith(
      "lyria",
    );
  });

  it("shows a Gemini hint and Open Settings for unconfigured Lyria", async () => {
    const user = userEvent.setup();
    const onOpenSettings = vi.fn();
    vi.mocked(window.composer.settings.getMusicProvider).mockResolvedValue({
      activeProviderId: "lyria",
    });

    render(<ChatMusicProviderPicker onOpenSettings={onOpenSettings} />);

    expect(
      await screen.findByText(
        "Add a Gemini API key in Settings to generate music with Lyria.",
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Open Settings" }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it("renders without crashing when composer is missing", async () => {
    // @ts-expect-error test harness
    window.composer = undefined;

    render(<ChatMusicProviderPicker />);

    const trigger = await screen.findByRole("combobox", {
      name: "Music provider",
    });
    expect(within(trigger).getByText("ElevenLabs")).toBeInTheDocument();
    expect(
      screen.queryByText("Add an ElevenLabs API key in Settings to generate music."),
    ).not.toBeInTheDocument();
  });
});
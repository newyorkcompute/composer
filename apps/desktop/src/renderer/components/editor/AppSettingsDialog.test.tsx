// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createAgent } from "@ui-sdk/react/agent";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_OPENAI_BASE_URL,
  DEFAULT_OPENAI_MODEL,
} from "../../../shared/openai-settings";
import type { ComposerDesktopApi } from "../../../shared/ipc";
import { AppSettingsDialog } from "./AppSettingsDialog";

const agent = createAgent();

vi.mock("./RecordingSettingsSection", () => ({
  RecordingSettingsSection: () => <p>Recording settings</p>,
}));

function createComposerMock(): ComposerDesktopApi {
  return {
    version: "test",
    agent: {
      stream: vi.fn(),
      abort: vi.fn(),
      status: vi.fn().mockResolvedValue({ providerId: "openai", configured: true }),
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
      getAnthropic: vi.fn().mockResolvedValue({
        configured: false,
        source: "none",
        secureStorageAvailable: true,
      }),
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
      getElevenLabs: vi.fn().mockResolvedValue({
        configured: false,
        source: "none",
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
      getMusicProvider: vi.fn().mockResolvedValue({ activeProviderId: "lyria" }),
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
      status: vi.fn().mockResolvedValue({
        running: true,
        url: "http://127.0.0.1:47321/mcp",
      }),
      setReady: vi.fn(),
      onToolCall: vi.fn(() => () => undefined),
      complete: vi.fn(),
    },
  };
}

describe("AppSettingsDialog", () => {
  beforeEach(() => {
    window.composer = createComposerMock();
  });

  it("loads OpenAI settings once when opened and does not refresh agent availability", async () => {
    const onChatSettingsChange = vi.fn();
    const { rerender } = render(
      <AppSettingsDialog
        open
        onOpenChange={vi.fn()}
        onChatSettingsChange={onChatSettingsChange}
      />,
    );

    await screen.findByText("Key saved");
    expect(window.composer.settings.getOpenAi).toHaveBeenCalledTimes(1);
    expect(onChatSettingsChange).not.toHaveBeenCalled();

    rerender(
      <AppSettingsDialog
        open
        onOpenChange={vi.fn()}
        onChatSettingsChange={onChatSettingsChange}
      />,
    );

    await waitFor(() => {
      expect(window.composer.settings.getOpenAi).toHaveBeenCalledTimes(1);
    });
    expect(onChatSettingsChange).not.toHaveBeenCalled();
  });

  it("wires dialog title, close button, and Escape dismissal", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(<AppSettingsDialog open onOpenChange={onOpenChange} />);

    await screen.findByText("Key saved");
    const dialog = screen.getByRole("dialog", { name: "Settings" });
    expect(dialog).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Close settings" }));
    expect(onOpenChange).toHaveBeenCalledWith(false, expect.anything());

    await user.keyboard("{Escape}");
    expect(onOpenChange).toHaveBeenCalledTimes(2);
  });

  it("does not load settings while closed and keeps sections mounted during exit transition", async () => {
    let finishExit: (() => void) | undefined;
    const finished = new Promise<void>((resolve) => {
      finishExit = resolve;
    });

    const { rerender } = render(
      <AppSettingsDialog open={false} onOpenChange={vi.fn()} />,
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(window.composer.settings.getOpenAi).not.toHaveBeenCalled();

    rerender(<AppSettingsDialog open onOpenChange={vi.fn()} />);
    await screen.findByText("Key saved");
    expect(window.composer.settings.getOpenAi).toHaveBeenCalledTimes(1);

    const dialog = screen.getByRole("dialog", { name: "Settings" });
    const getAnimationsSpy = vi
      .spyOn(dialog, "getAnimations")
      .mockReturnValue([{ finished } as unknown as Animation]);

    rerender(<AppSettingsDialog open={false} onOpenChange={vi.fn()} />);

    expect(screen.getByText("Key saved")).toBeInTheDocument();

    getAnimationsSpy.mockReturnValue([]);
    finishExit?.();
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    getAnimationsSpy.mockRestore();
  });

  it("exposes the Settings dialog to the UI SDK agent", async () => {
    const onOpenChange = vi.fn();
    function Harness() {
      const [open, setOpen] = useState(true);
      return (
        <AppSettingsDialog
          open={open}
          onOpenChange={(next) => {
            onOpenChange(next);
            setOpen(next);
          }}
        />
      );
    }

    render(<Harness />);

    await screen.findByText("Key saved");
    const components = agent
      .snapshot()
      .filter((entry) => !entry.offPage && entry.component !== "more" && entry.component !== "closed");
    for (const entry of components) {
      expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy();
    }
    expect(components.map((entry) => entry.label)).toContain("Settings");

    const result = await agent.act({
      steps: [{ ref: "Settings", action: "setOpen", args: [false] }],
    });
    expect(result.ok, result.error?.message).toBe(true);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows one page at a time and keeps a key that is typed but not saved", async () => {
    const user = userEvent.setup();
    render(<AppSettingsDialog open onOpenChange={vi.fn()} />);
    expect(screen.getByRole("tab", { name: "General" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("combobox", { name: "Appearance" })).toBeVisible();

    await user.click(screen.getByRole("tab", { name: "API keys" }));
    expect(screen.queryByRole("combobox", { name: "Appearance" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Anthropic Claude" }));
    const field = within(screen.getByRole("region", { name: "Anthropic Claude" })).getByLabelText(
      "API key",
    );
    await user.type(field, "sk-ant");

    await user.click(screen.getByRole("tab", { name: "Recording" }));
    expect(screen.getByText("Recording settings")).toBeVisible();
    await user.click(screen.getByRole("tab", { name: "API keys" }));
    expect(screen.queryByText("Recording settings")).not.toBeInTheDocument();
    expect(field).toBeVisible();
    expect(field).toHaveValue("sk-ant");
  });

  it("leads from sound profiles to the ElevenLabs key they need", async () => {
    const user = userEvent.setup();
    render(<AppSettingsDialog open initialPage="music" onOpenChange={vi.fn()} />);

    await user.click(await screen.findByRole("button", { name: "Add ElevenLabs key" }));
    expect(screen.getByRole("tab", { name: "API keys" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: "ElevenLabs" })).toBeVisible();
  });
});

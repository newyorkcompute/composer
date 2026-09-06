// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_OPENAI_BASE_URL,
  DEFAULT_OPENAI_MODEL,
} from "../../../shared/openai-settings";
import type { ComposerDesktopApi } from "../../../shared/ipc";
import { AppSettingsDialog } from "./AppSettingsDialog";

vi.mock("./ElevenLabsSettingsSection", () => ({
  ElevenLabsSettingsSection: () => null,
}));

vi.mock("./SoundProfilesSection", () => ({
  SoundProfilesSection: () => null,
}));

function createComposerMock(): ComposerDesktopApi {
  return {
    version: "test",
    agent: {
      stream: vi.fn(),
      abort: vi.fn(),
      status: vi.fn(),
      onChunk: vi.fn(() => () => undefined),
    },
    planner: { plan: vi.fn() },
    music: {
      generate: vi.fn(),
      inpaint: vi.fn(),
      generateWithReference: vi.fn(),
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
      getElevenLabs: vi.fn(),
      setElevenLabs: vi.fn(),
      removeElevenLabs: vi.fn(),
      testElevenLabs: vi.fn(),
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
  };
}

describe("AppSettingsDialog OpenAI stability", () => {
  beforeEach(() => {
    window.composer = createComposerMock();
  });

  it("loads OpenAI settings once when opened and does not refresh agent availability", async () => {
    const onOpenAiConfiguredChange = vi.fn();
    const { rerender } = render(
      <AppSettingsDialog
        open
        onOpenChange={vi.fn()}
        onOpenAiConfiguredChange={onOpenAiConfiguredChange}
      />,
    );

    await screen.findByText("Saved key");
    expect(window.composer.settings.getOpenAi).toHaveBeenCalledTimes(1);
    expect(onOpenAiConfiguredChange).not.toHaveBeenCalled();

    rerender(
      <AppSettingsDialog
        open
        onOpenChange={vi.fn()}
        onOpenAiConfiguredChange={onOpenAiConfiguredChange}
      />,
    );

    await waitFor(() => {
      expect(window.composer.settings.getOpenAi).toHaveBeenCalledTimes(1);
    });
    expect(onOpenAiConfiguredChange).not.toHaveBeenCalled();
  });
});

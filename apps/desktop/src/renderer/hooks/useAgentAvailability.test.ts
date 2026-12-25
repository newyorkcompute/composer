// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AgentStatus } from "../../shared/agent-chat";
import type { ComposerDesktopApi } from "../../shared/ipc";
import { useAgentAvailability } from "./useAgentAvailability";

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

const agentStatus = (
  providerId: AgentStatus["providerId"],
  configured: boolean,
): AgentStatus => ({ providerId, modelId: null, configured, providers: [] });

describe("useAgentAvailability", () => {
  beforeEach(() => {
    window.composer = createComposerMock();
  });

  it("starts in loading and resolves configured status on mount", async () => {
    vi.mocked(window.composer.agent.status).mockResolvedValue(agentStatus("openai", true));

    const { result } = renderHook(() => useAgentAvailability());

    expect(result.current.availability).toEqual({ status: "loading" });
    await waitFor(() => {
      expect(result.current.availability).toEqual({ status: "configured" });
    });
  });

  it("resolves unconfigured status on mount", async () => {
    vi.mocked(window.composer.agent.status).mockResolvedValue(agentStatus("gemini", false));

    const { result } = renderHook(() => useAgentAvailability());

    await waitFor(() => {
      expect(result.current.availability).toEqual({
        status: "unconfigured",
        providerId: "gemini",
      });
    });
  });

  it("surfaces safe errors from status checks", async () => {
    vi.mocked(window.composer.agent.status).mockRejectedValue(
      new Error("Agent unavailable."),
    );

    const { result } = renderHook(() => useAgentAvailability());

    await waitFor(() => {
      expect(result.current.availability).toEqual({
        status: "error",
        message: "Agent unavailable.",
      });
    });
  });

  it("refreshes when the refresh token changes", async () => {
    vi.mocked(window.composer.agent.status).mockResolvedValue(agentStatus("openai", true));

    const { rerender } = renderHook(
      ({ refreshToken }) => useAgentAvailability(refreshToken),
      { initialProps: { refreshToken: 0 } },
    );

    await waitFor(() => {
      expect(window.composer.agent.status).toHaveBeenCalledTimes(1);
    });

    rerender({ refreshToken: 1 });

    await waitFor(() => {
      expect(window.composer.agent.status).toHaveBeenCalledTimes(2);
    });
  });

  it("ignores stale status responses when a newer request finishes first", async () => {
    let resolveFirst: ((value: AgentStatus) => void) | undefined;
    const first = new Promise<AgentStatus>((resolve) => {
      resolveFirst = resolve;
    });
    vi.mocked(window.composer.agent.status)
      .mockImplementationOnce(() => first)
      .mockResolvedValueOnce(agentStatus("openai", true));

    const { result, rerender } = renderHook(
      ({ refreshToken }) => useAgentAvailability(refreshToken),
      { initialProps: { refreshToken: 0 } },
    );

    rerender({ refreshToken: 1 });

    await waitFor(() => {
      expect(window.composer.agent.status).toHaveBeenCalledTimes(2);
    });
    await waitFor(() => {
      expect(result.current.availability).toEqual({ status: "configured" });
    });

    await act(async () => {
      resolveFirst?.(agentStatus(null, false));
      await first;
    });

    expect(result.current.availability).toEqual({ status: "configured" });
  });

  it("switches model without going back to loading, and keeps the old one when that fails", async () => {
    vi.mocked(window.composer.agent.status).mockResolvedValue(agentStatus("openai", true));
    const { result } = renderHook(() => useAgentAvailability());
    await waitFor(() => expect(result.current.agentStatus?.providerId).toBe("openai"));

    const choice = { providerId: "anthropic", modelId: "claude-opus-5-6" } as const;
    vi.mocked(window.composer.settings.setChatModel).mockResolvedValueOnce(
      agentStatus("anthropic", true),
    );
    await act(() => result.current.selectModel(choice));
    expect(window.composer.settings.setChatModel).toHaveBeenCalledWith(choice);
    expect(result.current.agentStatus?.providerId).toBe("anthropic");
    expect(result.current.availability).toEqual({ status: "configured" });

    vi.mocked(window.composer.settings.setChatModel).mockRejectedValueOnce(new Error("disk full"));
    await act(() => result.current.selectModel({ providerId: "gemini", modelId: "gemini-helium" }));
    expect(result.current.agentStatus?.providerId).toBe("anthropic");
    expect(result.current.selectError).toBe("Could not change the chat model.");
  });
});

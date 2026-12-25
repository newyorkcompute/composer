// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OpenProjectResult } from "../../shared/ipc";
import { DEMO_PROJECT, EMPTY_PROJECT } from "@composer/song";
import {
  ProjectStoreProvider,
  useProjectStore,
  useProjectStoreMeta,
} from "./useProjectStore";

const engine = vi.hoisted(() => ({ stop: vi.fn() }));
vi.mock("@/lib/audio/audio-engine", () => ({ audioEngine: engine }));

function setupWindowComposerMock() {
  window.composer = {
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
      getGeneration: vi.fn().mockResolvedValue({
        projectGeneration: 1,
        viewState: { browserOpen: true },
      }),
      autosave: vi.fn().mockResolvedValue(undefined),
      loadRecovery: vi.fn().mockResolvedValue(null),
      setDirty: vi.fn().mockResolvedValue(undefined),
      setViewState: vi.fn().mockResolvedValue(undefined),
      syncPreviewManifest: vi.fn().mockResolvedValue(undefined),
      clearPreviewManifest: vi.fn().mockResolvedValue(undefined),
      rejectPreviewManifest: vi.fn().mockResolvedValue(undefined),
      confirmDiscard: vi.fn().mockResolvedValue(true),
    },
    app: {
      onMenuCommand: vi.fn(() => () => undefined),
      setHistoryState: vi.fn().mockResolvedValue(undefined),
      onProjectOpened: vi.fn(() => () => undefined),
      onPreviewDiscardedByMain: vi.fn(() => () => undefined),
      onSaveBeforeClose: vi.fn(() => () => undefined),
      respondToClose: vi.fn(),
    },
    files: {
      deleteStagedAsset: vi.fn().mockResolvedValue(undefined),
    },
  } as unknown as typeof window.composer;
}

function wrapper({ children }: { children: ReactNode }) {
  return <ProjectStoreProvider>{children}</ProjectStoreProvider>;
}

describe("useProjectStore", () => {
  beforeEach(() => {
    setupWindowComposerMock();
  });

  // Startup runs once per module load, so the test that waits for it goes first.
  it("restores each project's sidebar and saves changes without marking an edit", async () => {
    let openFromMenu: ((opened: OpenProjectResult) => void) | undefined;
    window.composer.app.onProjectOpened = (listener) => {
      openFromMenu = listener;
      return () => undefined;
    };
    const { result } = renderHook(
      () => ({ ...useProjectStore(), ...useProjectStoreMeta() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.projectSessionReady).toBe(true));
    expect(result.current.browserOpen).toBe(true);

    act(() =>
      openFromMenu?.({
        project: DEMO_PROJECT,
        projectGeneration: 4,
        viewState: { browserOpen: false },
      }),
    );
    expect(result.current.browserOpen).toBe(false);

    act(() => result.current.setBrowserOpen(true));

    expect(result.current.browserOpen).toBe(true);
    expect(window.composer.projects.setViewState).toHaveBeenCalledExactlyOnceWith(
      { browserOpen: true },
      4,
    );
    expect(result.current.isDirty).toBe(false);
    expect(result.current.canUndo).toBe(false);
  });

  it("stops the song that plays when another one replaces it, even with the same id", async () => {
    const session = { projectGeneration: 5, viewState: { browserOpen: true } };
    vi.mocked(window.composer.projects.open).mockResolvedValue({ ...session, project: EMPTY_PROJECT });
    vi.mocked(window.composer.projects.startNew).mockResolvedValue(session);
    const { result } = renderHook(() => useProjectStore(), { wrapper });
    engine.stop.mockClear();

    await act(() => result.current.openProject());
    expect(engine.stop).toHaveBeenCalledTimes(1);
    await act(() => result.current.newProject());
    expect(engine.stop).toHaveBeenCalledTimes(2);
  });

  it("subscribes to content updates when dispatch changes tempo", async () => {
    const { result } = renderHook(() => useProjectStore(), { wrapper });

    await waitFor(() => {
      expect(result.current.projectGeneration).toBeGreaterThan(0);
    });

    const before = result.current.project.tempo;

    act(() => {
      result.current.dispatch({ type: "SET_TEMPO", tempo: before + 8 });
    });

    expect(result.current.project.tempo).toBe(before + 8);
  });
});
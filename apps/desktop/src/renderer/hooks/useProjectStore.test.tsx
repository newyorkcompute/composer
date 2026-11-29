// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectStoreProvider, useProjectStore } from "./useProjectStore";

function setupWindowComposerMock() {
  window.composer = {
    projects: {
      open: vi.fn(),
      save: vi.fn(),
      saveAs: vi.fn(),
      startNew: vi.fn(),
      getGeneration: vi.fn().mockResolvedValue(1),
      autosave: vi.fn().mockResolvedValue(undefined),
      loadRecovery: vi.fn().mockResolvedValue(null),
      setDirty: vi.fn().mockResolvedValue(undefined),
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
// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  refreshMusicProviderSelection,
  resetMusicProviderSelectionForTest,
} from "./music-provider-selection";
import { useMusicProviderSelection } from "./useMusicProviderSelection";
import { mockComposerApi } from "../../test/composer-api";

describe("useMusicProviderSelection", () => {
  beforeEach(() => {
    resetMusicProviderSelectionForTest();
    window.composer = mockComposerApi({
      settings: {
        getMusicProvider: vi.fn().mockResolvedValue({
          activeProviderId: "elevenlabs",
          configuredProviderIds: ["elevenlabs"],
        }),
        setMusicProvider: vi
          .fn()
          .mockImplementation(async (activeProviderId) => ({ activeProviderId })),
      },
    });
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

    vi.mocked(window.composer.settings.getMusicProvider).mockResolvedValueOnce({
      activeProviderId: "elevenlabs",
      configuredProviderIds: ["lyria", "elevenlabs"],
    });

    await act(async () => {
      await refreshMusicProviderSelection();
    });

    await waitFor(() => {
      expect(result.current.configuredProviderIds).toContain("lyria");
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
    expect(result.current.configuredProviderIds).toEqual([]);
  });
});
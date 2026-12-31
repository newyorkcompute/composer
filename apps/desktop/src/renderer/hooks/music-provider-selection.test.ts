// @vitest-environment jsdom
import type { MusicProviderStatus } from "@composer/ai-music/music-provider";
import "../../test/setup-react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getMusicProviderSelectionSnapshot,
  loadMusicProviderSelection,
  refreshMusicProviderSelection,
  resetMusicProviderSelectionForTest,
  selectMusicProvider,
  subscribeMusicProviderSelection,
} from "./music-provider-selection";
import { mockComposerApi } from "../../test/composer-api";

describe("music-provider-selection", () => {
  beforeEach(() => {
    resetMusicProviderSelectionForTest();
    window.composer = mockComposerApi({
      settings: {
        getMusicProvider: vi.fn().mockResolvedValue({
          activeProviderId: "elevenlabs",
          configuredProviderIds: ["elevenlabs"],
        }),
        setMusicProvider: vi.fn().mockResolvedValue({ activeProviderId: "lyria" }),
      },
    });
  });

  afterEach(() => {
    resetMusicProviderSelectionForTest();
  });

  it("loads provider and configured flags from settings", async () => {
    await loadMusicProviderSelection();

    expect(window.composer.settings.getMusicProvider).toHaveBeenCalled();
    expect(getMusicProviderSelectionSnapshot()).toMatchObject({
      activeProviderId: "elevenlabs",
      configuredProviderIds: ["elevenlabs"],
      hasLoaded: true,
      settingsAvailable: true,
      error: null,
    });
  });

  it("selects a provider via IPC and updates the snapshot", async () => {
    await loadMusicProviderSelection();

    await selectMusicProvider("lyria");

    expect(window.composer.settings.setMusicProvider).toHaveBeenCalledWith(
      "lyria",
    );
    expect(getMusicProviderSelectionSnapshot().activeProviderId).toBe("lyria");
  });

  it("keeps a new choice when the window gets focus while it is saved", async () => {
    const unsubscribe = subscribeMusicProviderSelection(vi.fn());
    await loadMusicProviderSelection();
    const selecting = selectMusicProvider("lyria");
    window.dispatchEvent(new Event("focus"));
    await selecting;
    expect(window.composer.settings.getMusicProvider).toHaveBeenCalledOnce();
    expect(getMusicProviderSelectionSnapshot().activeProviderId).toBe("lyria");

    window.dispatchEvent(new Event("focus"));
    expect(window.composer.settings.getMusicProvider).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it("saves the active provider when the user picks it", async () => {
    await loadMusicProviderSelection();

    await selectMusicProvider("elevenlabs");

    expect(window.composer.settings.setMusicProvider).toHaveBeenCalledWith(
      "elevenlabs",
    );
  });

  it("notifies subscribers when the active provider changes", async () => {
    const listener = vi.fn();
    subscribeMusicProviderSelection(listener);
    await loadMusicProviderSelection();
    listener.mockClear();

    await selectMusicProvider("lyria");

    expect(listener).toHaveBeenCalled();
    expect(getMusicProviderSelectionSnapshot().activeProviderId).toBe("lyria");
  });

  it("defaults safely when composer settings is missing", async () => {
    // @ts-expect-error test harness
    window.composer = undefined;

    await expect(loadMusicProviderSelection()).resolves.toBeUndefined();
    expect(getMusicProviderSelectionSnapshot()).toMatchObject({
      activeProviderId: "elevenlabs",
      configuredProviderIds: [],
      hasLoaded: true,
      settingsAvailable: false,
    });
    await expect(selectMusicProvider("lyria")).resolves.toBeUndefined();
  });

  it("refresh reloads configured flags", async () => {
    await loadMusicProviderSelection();
    vi.mocked(window.composer.settings.getMusicProvider).mockResolvedValueOnce({
      activeProviderId: "elevenlabs",
      configuredProviderIds: ["lyria", "elevenlabs"],
    });

    await refreshMusicProviderSelection();

    expect(getMusicProviderSelectionSnapshot().configuredProviderIds).toContain("lyria");
  });

  it("surfaces load errors", async () => {
    vi.mocked(window.composer.settings.getMusicProvider).mockRejectedValueOnce(
      new Error("Load failed."),
    );

    await loadMusicProviderSelection();

    expect(getMusicProviderSelectionSnapshot()).toMatchObject({
      hasLoaded: true,
      error: "Load failed.",
    });
  });

  it("does not let an in-flight load overwrite a newer selection", async () => {
    let resolveProvider:
      | ((value: MusicProviderStatus) => void)
      | undefined;
    let providerReads = 0;
    vi.mocked(window.composer.settings.getMusicProvider).mockImplementation(
      () => {
        providerReads += 1;
        if (providerReads === 1) {
          return new Promise((resolve) => {
            resolveProvider = resolve;
          });
        }
        return Promise.resolve({
          activeProviderId: "lyria" as const,
          configuredProviderIds: [],
        });
      },
    );

    const load = loadMusicProviderSelection();
    await selectMusicProvider("lyria");
    resolveProvider?.({
      activeProviderId: "elevenlabs",
      configuredProviderIds: [],
    });
    await load;

    expect(getMusicProviderSelectionSnapshot()).toMatchObject({
      activeProviderId: "lyria",
      isLoading: false,
      isSelecting: false,
      hasLoaded: true,
    });
  });

  it("surfaces select errors", async () => {
    await loadMusicProviderSelection();
    vi.mocked(window.composer.settings.setMusicProvider).mockRejectedValueOnce(
      new Error("Select failed."),
    );

    await selectMusicProvider("lyria");

    expect(getMusicProviderSelectionSnapshot()).toMatchObject({
      activeProviderId: "elevenlabs",
      error: "Select failed.",
      isSelecting: false,
    });
  });
});
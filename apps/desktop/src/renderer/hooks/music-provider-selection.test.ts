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
import { mockComposerApi, STORED_KEY } from "../../test/composer-api";

describe("music-provider-selection", () => {
  beforeEach(() => {
    resetMusicProviderSelectionForTest();
    window.composer = mockComposerApi({
      settings: {
        getElevenLabs: vi.fn().mockResolvedValue(STORED_KEY),
        getMusicProvider: vi.fn().mockResolvedValue({ activeProviderId: "elevenlabs" }),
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
    expect(window.composer.settings.getElevenLabs).toHaveBeenCalled();
    expect(window.composer.settings.getGemini).toHaveBeenCalled();
    expect(getMusicProviderSelectionSnapshot()).toMatchObject({
      activeProviderId: "elevenlabs",
      elevenLabsConfigured: true,
      lyriaConfigured: false,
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

  it("saves the active provider when the user picks it", async () => {
    await loadMusicProviderSelection();

    await selectMusicProvider("elevenlabs");

    expect(window.composer.settings.setMusicProvider).toHaveBeenCalledWith(
      "elevenlabs",
    );
  });

  it("still shows the active provider when the other key can't be read", async () => {
    vi.mocked(window.composer.settings.getMusicProvider).mockResolvedValue({
      activeProviderId: "lyria",
      configuredProviderIds: ["lyria"],
    });
    vi.mocked(window.composer.settings.getElevenLabs).mockRejectedValue(
      new Error("could not be decrypted"),
    );
    vi.mocked(window.composer.settings.getGemini).mockResolvedValue({
      configured: true,
      source: "stored",
      secureStorageAvailable: true,
    });

    await loadMusicProviderSelection();

    expect(getMusicProviderSelectionSnapshot()).toMatchObject({
      activeProviderId: "lyria",
      elevenLabsConfigured: false,
      lyriaConfigured: true,
      error: null,
    });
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
      elevenLabsConfigured: false,
      lyriaConfigured: false,
      hasLoaded: true,
      settingsAvailable: false,
    });
    await expect(selectMusicProvider("lyria")).resolves.toBeUndefined();
  });

  it("refresh reloads configured flags", async () => {
    await loadMusicProviderSelection();
    vi.mocked(window.composer.settings.getGemini).mockResolvedValueOnce({
      configured: true,
      source: "stored",
      secureStorageAvailable: true,
    });

    await refreshMusicProviderSelection();

    expect(getMusicProviderSelectionSnapshot().lyriaConfigured).toBe(true);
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
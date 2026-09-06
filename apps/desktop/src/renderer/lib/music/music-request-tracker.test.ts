import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cancelTrackedMusicRequest,
  cancelTrackedMusicRequests,
  getTrackedMusicRequestIdsForTest,
  trackMusicRequest,
  untrackMusicRequest,
} from "./music-request-tracker";

function installComposerMock(): void {
  globalThis.window = {
    composer: {
      music: {
        generate: vi.fn(),
        plan: vi.fn(),
        cancel: vi.fn().mockResolvedValue(undefined),
      },
    },
  } as unknown as Window & typeof globalThis;
}

describe("music-request-tracker", () => {
  beforeEach(() => {
    installComposerMock();
    cancelTrackedMusicRequests();
  });

  afterEach(() => {
    cancelTrackedMusicRequests();
    vi.restoreAllMocks();
  });

  it("tracks active request ids until untrack", () => {
    trackMusicRequest("00000000-0000-4000-8000-000000000001");
    trackMusicRequest("00000000-0000-4000-8000-000000000002");
    expect(getTrackedMusicRequestIdsForTest()).toEqual([
      "00000000-0000-4000-8000-000000000001",
      "00000000-0000-4000-8000-000000000002",
    ]);

    untrackMusicRequest("00000000-0000-4000-8000-000000000001");
    expect(getTrackedMusicRequestIdsForTest()).toEqual([
      "00000000-0000-4000-8000-000000000002",
    ]);
  });

  it("cancels only one tracked request id and leaves others active", () => {
    trackMusicRequest("00000000-0000-4000-8000-000000000001");
    trackMusicRequest("00000000-0000-4000-8000-000000000002");
    vi.mocked(window.composer.music.cancel).mockClear();

    cancelTrackedMusicRequest("00000000-0000-4000-8000-000000000001");

    expect(window.composer.music.cancel).toHaveBeenCalledOnce();
    expect(window.composer.music.cancel).toHaveBeenCalledWith(
      "00000000-0000-4000-8000-000000000001",
    );
    expect(getTrackedMusicRequestIdsForTest()).toEqual([
      "00000000-0000-4000-8000-000000000002",
    ]);
  });

  it("cancels all tracked request ids and clears only the snapshotted set", () => {
    trackMusicRequest("00000000-0000-4000-8000-000000000001");
    trackMusicRequest("00000000-0000-4000-8000-000000000002");
    vi.mocked(window.composer.music.cancel).mockClear();

    cancelTrackedMusicRequests();

    expect(window.composer.music.cancel).toHaveBeenCalledTimes(2);
    expect(window.composer.music.cancel).toHaveBeenCalledWith(
      "00000000-0000-4000-8000-000000000001",
    );
    expect(window.composer.music.cancel).toHaveBeenCalledWith(
      "00000000-0000-4000-8000-000000000002",
    );
    expect(getTrackedMusicRequestIdsForTest()).toEqual([]);
  });

  it("keeps request ids tracked during cancellation in the active set", () => {
    trackMusicRequest("00000000-0000-4000-8000-000000000001");
    let trackDuringCancel = true;
    vi.mocked(window.composer.music.cancel).mockImplementation(() => {
      if (trackDuringCancel) {
        trackMusicRequest("00000000-0000-4000-8000-000000000002");
      }
      return Promise.resolve();
    });

    cancelTrackedMusicRequests();

    expect(window.composer.music.cancel).toHaveBeenCalledWith(
      "00000000-0000-4000-8000-000000000001",
    );
    expect(getTrackedMusicRequestIdsForTest()).toEqual([
      "00000000-0000-4000-8000-000000000002",
    ]);

    trackDuringCancel = false;
    vi.mocked(window.composer.music.cancel).mockClear();
    cancelTrackedMusicRequests();
    expect(window.composer.music.cancel).toHaveBeenCalledWith(
      "00000000-0000-4000-8000-000000000002",
    );
    expect(getTrackedMusicRequestIdsForTest()).toEqual([]);
  });
});

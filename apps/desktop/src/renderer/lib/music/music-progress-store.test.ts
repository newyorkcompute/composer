import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MusicProgressEvent } from "../../../shared/music-progress-schema";
import {
  clearMusicProgressOwnership,
  getActiveMusicProgressRequestIdForTest,
  getMusicProgressForRequest,
  getMusicProgressStoreSnapshot,
  getOwnedMusicProgressRequestIdsForTest,
  registerMusicProgressOwnership,
  resetMusicProgressStoreForTest,
  subscribeMusicProgressStore,
  unregisterMusicProgressOwnership,
} from "./music-progress-store";

const REQUEST_A = "00000000-0000-4000-8000-00000000000a";
const REQUEST_B = "00000000-0000-4000-8000-00000000000b";

function progressEvent(
  requestId: string,
  phase: MusicProgressEvent["phase"] = "connecting",
): MusicProgressEvent {
  return {
    requestId,
    phase,
    ...(phase === "receiving-audio"
      ? { audioChunkCount: 1, decodedAudioBytes: 128 }
      : {}),
  };
}

describe("music-progress-store", () => {
  let ipcListener: ((event: MusicProgressEvent) => void) | undefined;
  let unsubscribeIpc: (() => void) | undefined;

  beforeEach(() => {
    resetMusicProgressStoreForTest();
    ipcListener = undefined;
    unsubscribeIpc = undefined;
    globalThis.window = {
      composer: {
        music: {
          onProgress: vi.fn((listener: (event: MusicProgressEvent) => void) => {
            ipcListener = listener;
            unsubscribeIpc = vi.fn();
            return unsubscribeIpc;
          }),
        },
      },
    } as unknown as Window & typeof globalThis;
  });

  afterEach(() => {
    resetMusicProgressStoreForTest();
    vi.restoreAllMocks();
  });

  it("ignores IPC events for unknown request ids", () => {
    registerMusicProgressOwnership(REQUEST_A);
    subscribeMusicProgressStore(() => {});

    ipcListener?.(progressEvent(REQUEST_B, "receiving-audio"));

    expect(getMusicProgressStoreSnapshot()).toBeNull();
    expect(getMusicProgressForRequest(REQUEST_B)).toBeUndefined();
  });

  it("tracks only the active owned request for concurrent generations", () => {
    registerMusicProgressOwnership(REQUEST_A);
    subscribeMusicProgressStore(() => {});
    ipcListener?.(progressEvent(REQUEST_A, "connecting"));

    registerMusicProgressOwnership(REQUEST_B);
    ipcListener?.(progressEvent(REQUEST_B, "receiving-audio"));
    ipcListener?.(progressEvent(REQUEST_A, "metadata-ready"));

    expect(getActiveMusicProgressRequestIdForTest()).toBe(REQUEST_B);
    expect(getMusicProgressStoreSnapshot()?.requestId).toBe(REQUEST_B);
    expect(getMusicProgressStoreSnapshot()?.phase).toBe("receiving-audio");
    expect(getMusicProgressForRequest(REQUEST_A)?.phase).toBe("metadata-ready");
  });

  it("falls back to the remaining owned request after the active one completes", () => {
    registerMusicProgressOwnership(REQUEST_A);
    registerMusicProgressOwnership(REQUEST_B);
    subscribeMusicProgressStore(() => {});

    ipcListener?.(progressEvent(REQUEST_A, "connecting"));
    ipcListener?.(progressEvent(REQUEST_B, "plan-ready"));
    ipcListener?.(progressEvent(REQUEST_B, "complete"));

    expect(getOwnedMusicProgressRequestIdsForTest()).toEqual([REQUEST_A]);
    expect(getActiveMusicProgressRequestIdForTest()).toBe(REQUEST_A);
    expect(getMusicProgressStoreSnapshot()?.phase).toBe("connecting");
  });

  it("clears ownership and notifies listeners on unregister and clear", () => {
    const listener = vi.fn();
    registerMusicProgressOwnership(REQUEST_A);
    subscribeMusicProgressStore(listener);
    ipcListener?.(progressEvent(REQUEST_A, "finalizing"));

    unregisterMusicProgressOwnership(REQUEST_A);
    expect(getOwnedMusicProgressRequestIdsForTest()).toEqual([]);
    expect(getMusicProgressStoreSnapshot()).toBeNull();
    expect(listener).toHaveBeenCalled();

    registerMusicProgressOwnership(REQUEST_B);
    ipcListener?.(progressEvent(REQUEST_B, "connecting"));
    clearMusicProgressOwnership();
    expect(getOwnedMusicProgressRequestIdsForTest()).toEqual([]);
    expect(getMusicProgressStoreSnapshot()).toBeNull();
  });

  it("subscribes to IPC on first listener and unsubscribes when idle", () => {
    const unsubscribe = subscribeMusicProgressStore(() => {});
    expect(window.composer.music.onProgress).toHaveBeenCalledOnce();

    unsubscribe();
    expect(unsubscribeIpc).toHaveBeenCalledOnce();
  });

  it("returns a stable snapshot while progress is unchanged", () => {
    registerMusicProgressOwnership(REQUEST_A);
    subscribeMusicProgressStore(() => {});
    ipcListener?.(progressEvent(REQUEST_A, "receiving-audio"));

    const first = getMusicProgressStoreSnapshot();
    const second = getMusicProgressStoreSnapshot();
    expect(first).not.toBeNull();
    expect(first).toBe(second);
  });
});

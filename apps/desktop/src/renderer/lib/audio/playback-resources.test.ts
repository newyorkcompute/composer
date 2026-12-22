import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AudioClip } from "@/lib/project";
import { DEFAULT_AUDIO_CLIP_FIELDS } from "@/lib/project/types";
import { createDefaultTrackInserts } from '@composer/desktop/shared/track-inserts';
import { createDefaultTrackAutomation } from "@composer/desktop/shared/track-automation";

const mockDispose = vi.fn();
const mockStop = vi.fn();
const mockDisconnect = vi.fn();
const mockConnect = vi.fn();
const mockStart = vi.fn();

let pendingLoads: Array<() => void> = [];
let pendingGrainLoads: Array<() => void> = [];
let grainLoadShouldFail = false;

let delayPlayerLoad = false;
let delayGrainLoad = false;

let playerLoadCalls = 0;

vi.mock("tone", () => {
  class MockGain {
    gain = {
      cancelScheduledValues: vi.fn(),
      setValueAtTime: vi.fn(),
      cancelAndHoldAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
    };
    dispose = mockDispose;
    disconnect = mockDisconnect;
    connect = vi.fn(function connect(this: MockGain, target: unknown) {
      mockConnect(target);
      return this;
    });
  }

  class MockPlayer {
    loaded = false;
    state = "stopped";
    playbackRate = 1;
    dispose = mockDispose;
    stop = mockStop;
    disconnect = mockDisconnect;
    connect = mockConnect;
    start = mockStart;

    async load(_url?: string) {
      playerLoadCalls += 1;
      if (!delayPlayerLoad) {
        this.loaded = true;
        return;
      }
      await new Promise<void>((resolve) => {
        pendingLoads.push(() => {
          this.loaded = true;
          resolve();
        });
      });
    }
  }

  class MockGrainPlayer {
    loaded = false;
    playbackRate = 1;
    dispose = mockDispose;
    stop = mockStop;
    disconnect = mockDisconnect;
    connect = mockConnect;
    start = mockStart;

    constructor(options?: { onload?: () => void; onerror?: (error: Error) => void }) {
      if (!delayGrainLoad) {
        queueMicrotask(() => {
          if (grainLoadShouldFail) {
            options?.onerror?.(new Error("GrainPlayer load failed"));
            return;
          }
          this.loaded = true;
          options?.onload?.();
        });
        return;
      }
      pendingGrainLoads.push(() => {
        if (grainLoadShouldFail) {
          options?.onerror?.(new Error("GrainPlayer load failed"));
          return;
        }
        this.loaded = true;
        options?.onload?.();
      });
    }
  }

  return {
    Gain: MockGain,
    Player: MockPlayer,
    GrainPlayer: MockGrainPlayer,
    now: vi.fn(() => 0),
    getTransport: vi.fn(),
    gainToDb: vi.fn((gain: number) => gain),
  };
});

vi.mock("./asset-url", () => ({
  assetUrl: (path: string) => `mock://${path}`,
}));

vi.mock("./asset-byte-cache", () => ({
  assetByteCache: {
    getNamespace: () => "default",
    getBlobUrl: vi.fn(async (_namespace: string, path: string) => `blob:mock://${path}`),
  },
}));

import {
  activeAudioClipResources,
  PlaybackResourceCache,
} from "./playback-resources";
import { assetByteCache } from "./asset-byte-cache";

function testClip(id: string, assetPath = `assets/${id}.wav`): AudioClip {
  return {
    id,
    trackId: "trk-audio",
    name: id,
    startBeat: 0,
    durationBeats: 4,
    assetPath,
    locked: false,
    ...DEFAULT_AUDIO_CLIP_FIELDS,
  };
}

function stretchClip(id: string): AudioClip {
  return {
    ...testClip(id),
    alignment: {
      requestedDurationSeconds: 4,
      sourceDurationSeconds: 4.5,
      requestedDurationBeats: 8,
      driftMs: 500,
      driftBeats: 0.5,
      tempoBpm: 120,
      mode: "stretch",
      sourceSecondsPerBeat: 4.5 / 8,
    },
  };
}

function flushPendingLoads(): void {
  const resolves = [...pendingLoads];
  pendingLoads = [];
  for (const resolve of resolves) resolve();
  const grainResolves = [...pendingGrainLoads];
  pendingGrainLoads = [];
  for (const resolve of grainResolves) resolve();
}

async function loadSourceAndWait(
  cache: PlaybackResourceCache,
  clip: AudioClip,
  session: number,
): Promise<ReturnType<PlaybackResourceCache["loadSource"]>> {
  const promise = cache.loadSource(clip, session);
  await Promise.resolve();
  flushPendingLoads();
  return promise;
}

describe("activeAudioClipResources", () => {
  it("maps clip ids to asset paths and player kinds", () => {
    const active = activeAudioClipResources([
      {
        id: "trk-audio",
        name: "Audio",
        kind: "audio",
        mute: false,
        solo: false,
        volume: 1,
        pan: 0,
        locked: false,
        inserts: createDefaultTrackInserts(),
        automation: createDefaultTrackAutomation(),
        clips: [testClip("clip-a", "assets/a.wav"), stretchClip("clip-b")],
      },
    ]);

    expect(active).toEqual(
      new Map([
        ["clip-a", { assetPath: "assets/a.wav", playerKind: "player" }],
        ["clip-b", { assetPath: "assets/clip-b.wav", playerKind: "grainPlayer" }],
      ]),
    );
  });
});

describe("PlaybackResourceCache", () => {
  beforeEach(() => {
    pendingLoads = [];
    pendingGrainLoads = [];
    grainLoadShouldFail = false;
    delayPlayerLoad = false;
    delayGrainLoad = false;
    playerLoadCalls = 0;
    mockDispose.mockClear();
    mockStop.mockClear();
    mockDisconnect.mockClear();
    mockConnect.mockClear();
    mockStart.mockClear();
    vi.mocked(assetByteCache.getBlobUrl).mockClear();
  });

  it("rejects stale in-flight loads after a new session begins", async () => {
    delayPlayerLoad = true;
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const clip = testClip("clip-a");

    const loadPromise = cache.loadSource(clip, session);
    cache.beginSession();
    await Promise.resolve();
    flushPendingLoads();
    const source = await loadPromise;

    expect(source).toBeNull();
    expect(cache.getLoadedSource("clip-a")).toBeNull();
  });

  it("prunes players when asset path or player kind changes", async () => {
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const clip = testClip("clip-a", "assets/old.wav");

    await loadSourceAndWait(cache, clip, session);
    cache.getClipGain("clip-a");

    cache.pruneToActiveClips(
      new Map([["clip-a", { assetPath: "assets/new.wav", playerKind: "player" }]]),
    );

    expect(cache.getLoadedSource("clip-a")).toBeNull();
    expect(mockDispose).toHaveBeenCalled();

    cache.pruneToActiveClips(new Map());
    expect(mockDispose.mock.calls.length).toBeGreaterThan(1);
  });

  it("fades a sounding clip out before disposing its source", async () => {
    vi.useFakeTimers();
    try {
      const cache = new PlaybackResourceCache();
      const clip = testClip("clip-a", "assets/old.wav");
      const source = await cache.loadSource(clip, cache.beginSession());
      const fadingGain = cache.getClipGain("clip-a");
      Object.assign(source!, { state: "started" });
      mockDispose.mockClear();

      cache.pruneToActiveClips(new Map());

      expect(fadingGain.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0, expect.any(Number));
      expect(mockDispose).not.toHaveBeenCalled();
      expect(cache.getLoadedSource("clip-a")).toBeNull();
      expect(cache.getClipGain("clip-a")).not.toBe(fadingGain);

      vi.runAllTimers();
      expect(mockDispose).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("recreates GrainPlayer when the same clip switches from keep to stretch", async () => {
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const clip = testClip("clip-a");

    const player = await loadSourceAndWait(cache, clip, session);
    expect(player?.constructor.name).toBe("MockPlayer");

    cache.pruneToActiveClips(
      new Map([["clip-a", { assetPath: clip.assetPath, playerKind: "grainPlayer" }]]),
    );

    const grain = await loadSourceAndWait(cache, stretchClip("clip-a"), session);

    expect(grain?.constructor.name).toBe("MockGrainPlayer");
    expect(cache.getLoadedSource("clip-a")).toBe(grain);
  });

  it("returns null when GrainPlayer load fails", async () => {
    grainLoadShouldFail = true;
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();

    const source = await cache.loadSource(stretchClip("clip-a"), session);
    await Promise.resolve();

    expect(source).toBeNull();
    expect(cache.getLoadedSource("clip-a")).toBeNull();
  });

  it("reuses a loaded player when clip id, asset path, and kind match", async () => {
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const clip = testClip("clip-a");

    const first = await loadSourceAndWait(cache, clip, session);

    const second = await cache.loadSource(clip, session);

    expect(first).toBe(second);
    expect(pendingLoads).toHaveLength(0);
  });

  it("loads players from shared cached bytes via blob URL", async () => {
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const clip = testClip("clip-a", "assets/a.wav");

    await loadSourceAndWait(cache, clip, session);

    expect(assetByteCache.getBlobUrl).toHaveBeenCalledWith("default", "assets/a.wav");
    expect(assetByteCache.getBlobUrl).toHaveBeenCalledTimes(1);
  });

  it("loads each Player URL exactly once", async () => {
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const clip = testClip("clip-a", "assets/a.wav");

    await loadSourceAndWait(cache, clip, session);

    expect(playerLoadCalls).toBe(1);
  });

  it("wires source to gain and destination once per clip", async () => {
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const clip = testClip("clip-a");
    const destination = { connect: vi.fn() };

    await loadSourceAndWait(cache, clip, session);

    cache.ensureClipWired("clip-a", "trk-audio", destination as never);
    cache.ensureClipWired("clip-a", "trk-audio", destination as never);

    expect(mockConnect).toHaveBeenCalledTimes(2);
    const clipGain = cache.getClipGain("clip-a");
    expect(mockConnect).toHaveBeenNthCalledWith(1, clipGain);
    expect(mockConnect).toHaveBeenNthCalledWith(2, destination);
  });

  it("invalidates stale in-flight Player when preview switches to stretch first", async () => {
    delayPlayerLoad = true;
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const clip = testClip("clip-a");

    const playerLoad = cache.loadSource(clip, session);
    await Promise.resolve();
    cache.pruneToActiveClips(
      new Map([["clip-a", { assetPath: clip.assetPath, playerKind: "grainPlayer" }]]),
    );
    const grain = await loadSourceAndWait(cache, stretchClip("clip-a"), session);
    flushPendingLoads();
    const stalePlayer = await playerLoad;

    expect(stalePlayer).toBeNull();
    expect(grain?.constructor.name).toBe("MockGrainPlayer");
    expect(cache.getLoadedSource("clip-a")).toBe(grain);
  });

  it("invalidates stale in-flight GrainPlayer when preview switches to keep first", async () => {
    delayGrainLoad = true;
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();

    void cache.loadSource(stretchClip("clip-a"), session);
    await Promise.resolve();
    cache.pruneToActiveClips(
      new Map([["clip-a", { assetPath: "assets/clip-a.wav", playerKind: "player" }]]),
    );
    const player = await loadSourceAndWait(cache, testClip("clip-a"), session);
    flushPendingLoads();

    expect(player?.constructor.name).toBe("MockPlayer");
    expect(cache.getLoadedSource("clip-a")).toBe(player);
  });

  it("disconnects clip wiring on stop and resource changes", async () => {
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const clip = testClip("clip-a", "assets/old.wav");
    const destination = { connect: vi.fn() };

    await loadSourceAndWait(cache, clip, session);
    cache.ensureClipWired("clip-a", "trk-audio", destination as never);
    mockDisconnect.mockClear();

    cache.stopPlayers();
    expect(mockDisconnect).toHaveBeenCalledTimes(2);

    cache.pruneToActiveClips(
      new Map([["clip-a", { assetPath: "assets/new.wav", playerKind: "player" }]]),
    );
    expect(mockDisconnect).toHaveBeenCalled();
  });
});

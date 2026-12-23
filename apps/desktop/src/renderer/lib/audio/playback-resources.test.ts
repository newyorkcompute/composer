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
const stretch = vi.hoisted(() => vi.fn());
const project = vi.hoisted(() => ({ namespace: "default" }));

let delayPlayerLoad = false;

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
    loaded: boolean;
    state = "stopped";
    playbackRate = 1;
    dispose = mockDispose;
    stop = mockStop;
    disconnect = mockDisconnect;
    connect = mockConnect;
    start = mockStart;

    constructor(readonly buffer?: unknown) {
      this.loaded = buffer !== undefined;
    }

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

  return {
    Gain: MockGain,
    Player: MockPlayer,
    now: vi.fn(() => 0),
    getTransport: vi.fn(),
    getContext: () => ({ decodeAudioData: async () => "decoded" }),
    gainToDb: vi.fn((gain: number) => gain),
  };
});

vi.mock("./asset-url", () => ({
  assetUrl: (path: string) => `mock://${path}`,
}));

vi.mock("./stretch-audio-buffer", () => ({ stretchAudioBuffer: stretch }));

vi.mock("./asset-byte-cache", () => ({
  assetByteCache: {
    getNamespace: () => project.namespace,
    fetchBytes: vi.fn(async () => new ArrayBuffer(4)),
    getBlobUrl: vi.fn(async (_namespace: string, path: string) => `blob:mock://${path}`),
  },
}));

import {
  activeAudioClipResources,
  PlaybackResourceCache,
} from "./playback-resources";
import { assetByteCache } from "./asset-byte-cache";
import { ORIGINAL_AUDIO } from "./clip-audio-render";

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
}

async function loadSourceAndWait(
  cache: PlaybackResourceCache,
  clip: AudioClip,
  session: number,
): Promise<ReturnType<PlaybackResourceCache["loadSource"]>> {
  const promise = cache.loadSource(clip, 120, session);
  await Promise.resolve();
  flushPendingLoads();
  return promise;
}

describe("activeAudioClipResources", () => {
  it("maps clip ids to asset paths and stretch rates", () => {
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
    ], 120);

    expect(active).toEqual(
      new Map([
        ["clip-a", { assetPath: "assets/a.wav", render: ORIGINAL_AUDIO }],
        ["clip-b", { assetPath: "assets/clip-b.wav", render: { ...ORIGINAL_AUDIO, stretchRate: 1.125 } }],
      ]),
    );
  });
});

describe("PlaybackResourceCache", () => {
  beforeEach(() => {
    pendingLoads = [];
    delayPlayerLoad = false;
    stretch.mockReset().mockResolvedValue("stretched");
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

    const loadPromise = cache.loadSource(clip, 120, session);
    cache.beginSession();
    await Promise.resolve();
    flushPendingLoads();
    const source = await loadPromise;

    expect(source).toBeNull();
    expect(cache.getLoadedSource("clip-a")).toBeNull();
  });

  it("prunes players when asset path or stretch rate changes", async () => {
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const clip = testClip("clip-a", "assets/old.wav");

    await loadSourceAndWait(cache, clip, session);
    cache.getClipGain("clip-a");

    cache.pruneToActiveClips(
      new Map([["clip-a", { assetPath: "assets/new.wav", render: ORIGINAL_AUDIO }]]),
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
      const source = await cache.loadSource(clip, 120, cache.beginSession());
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

  it("replaces the source when the same clip switches from keep to stretch", async () => {
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const clip = testClip("clip-a");

    const player = await loadSourceAndWait(cache, clip, session);
    expect(player).toHaveProperty("buffer", undefined);

    cache.pruneToActiveClips(
      new Map([["clip-a", { assetPath: clip.assetPath, render: { ...ORIGINAL_AUDIO, stretchRate: 1.125 } }]]),
    );

    const stretched = await loadSourceAndWait(cache, stretchClip("clip-a"), session);

    expect(stretched).toHaveProperty("buffer", "stretched");
    expect(cache.getLoadedSource("clip-a")).toBe(stretched);
  });

  it("returns null when stretching fails, and retries next time", async () => {
    stretch.mockRejectedValueOnce(new Error("No worklet"));
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();

    const source = await cache.loadSource(stretchClip("clip-a"), 120, session);
    await Promise.resolve();

    expect(source).toBeNull();
    expect(cache.getLoadedSource("clip-a")).toBeNull();
    expect(await cache.loadSource(stretchClip("clip-a"), 120, session)).not.toBeNull();
  });

  it("stretches a loop once for all its slices, and again when the tempo changes", async () => {
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const slices = ["a", "b", "c"].map((id) => ({
      ...stretchClip(id),
      assetPath: "assets/loop.wav",
    }));

    await Promise.all(slices.map((clip) => cache.loadSource(clip, 120, session)));
    expect(stretch).toHaveBeenCalledTimes(1);
    expect(stretch).toHaveBeenLastCalledWith("decoded", expect.closeTo(1.125, 8), 0);

    await cache.loadSource(slices[0]!, 90, session);
    expect(stretch).toHaveBeenCalledTimes(2);
    expect(stretch).toHaveBeenLastCalledWith("decoded", expect.closeTo(0.84375, 8), 0);
  });

  it("does not reuse stretched audio from another project with the same file name", async () => {
    const cache = new PlaybackResourceCache();
    await cache.loadSource(stretchClip("clip-a"), 120, cache.beginSession());

    project.namespace = "other";
    await cache.loadSource(stretchClip("clip-b"), 120, cache.beginSession());
    project.namespace = "default";

    expect(stretch).toHaveBeenCalledTimes(2);
  });

  it("reuses a loaded player when clip id, asset path, and kind match", async () => {
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const clip = testClip("clip-a");

    const first = await loadSourceAndWait(cache, clip, session);

    const second = await cache.loadSource(clip, 120, session);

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

    const playerLoad = cache.loadSource(clip, 120, session);
    await Promise.resolve();
    cache.pruneToActiveClips(
      new Map([["clip-a", { assetPath: clip.assetPath, render: { ...ORIGINAL_AUDIO, stretchRate: 1.125 } }]]),
    );
    const stretched = await loadSourceAndWait(cache, stretchClip("clip-a"), session);
    flushPendingLoads();
    const stalePlayer = await playerLoad;

    expect(stalePlayer).toBeNull();
    expect(stretched).toHaveProperty("buffer", "stretched");
    expect(cache.getLoadedSource("clip-a")).toBe(stretched);
  });

  it("invalidates a stale in-flight stretch when preview switches to keep first", async () => {
    let finishStretch: (buffer: string) => void = () => {};
    stretch.mockReturnValue(new Promise((resolve) => { finishStretch = resolve; }));
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();

    void cache.loadSource(stretchClip("clip-a"), 120, session);
    await Promise.resolve();
    cache.pruneToActiveClips(
      new Map([["clip-a", { assetPath: "assets/clip-a.wav", render: ORIGINAL_AUDIO }]]),
    );
    const player = await loadSourceAndWait(cache, testClip("clip-a"), session);
    finishStretch("stretched");
    await Promise.resolve();

    expect(player).toHaveProperty("buffer", undefined);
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
      new Map([["clip-a", { assetPath: "assets/new.wav", render: ORIGINAL_AUDIO }]]),
    );
    expect(mockDisconnect).toHaveBeenCalled();
  });

  it("plays a preloaded take without loading it again", async () => {
    vi.mocked(assetByteCache.fetchBytes).mockClear();
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const [first, second] = [
      testClip("clip-a", "assets/one.wav"),
      testClip("clip-a", "assets/two.wav"),
    ];
    await loadSourceAndWait(cache, first, session);
    playerLoadCalls = 0;
    cache.preload([second], 120);
    cache.pruneToActiveClips(
      new Map([["clip-a", { assetPath: first.assetPath, render: ORIGINAL_AUDIO }]]),
    );

    const source = await loadSourceAndWait(cache, second, session);

    expect(source).not.toBeNull();
    expect(playerLoadCalls).toBe(0);
    expect(assetByteCache.fetchBytes).toHaveBeenCalledOnce();
    expect(stretch).not.toHaveBeenCalled();
  });

  it("stops preloading at the memory limit", async () => {
    // Each take decodes to 160 MB, so the second one passes the limit.
    const big = { length: 20_000_000, numberOfChannels: 2 };
    stretch.mockResolvedValue(big);
    vi.mocked(assetByteCache.fetchBytes).mockClear();
    const cache = new PlaybackResourceCache();
    cache.preload(["a", "b", "c"].map(stretchClip), 120);

    await vi.waitFor(() => expect(stretch).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve, 5));

    expect(assetByteCache.fetchBytes).toHaveBeenCalledTimes(2);
  });
});

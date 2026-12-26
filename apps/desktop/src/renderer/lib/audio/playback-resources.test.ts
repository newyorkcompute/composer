import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AudioClip } from "@composer/song";
import { DEFAULT_AUDIO_CLIP_FIELDS } from "@composer/song/types";
import { createDefaultTrackInserts } from "@composer/song/track-inserts";
import { createDefaultTrackAutomation } from "@composer/song/track-automation";

const mockDispose = vi.fn();
const mockStop = vi.fn();
const mockDisconnect = vi.fn();
const mockConnect = vi.fn();
const mockStart = vi.fn();

const stretch = vi.hoisted(() => vi.fn());
const decode = vi.hoisted(() => vi.fn(async () => "decoded"));
const project = vi.hoisted(() => ({ namespace: "default" }));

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
  }

  return {
    Gain: MockGain,
    Player: MockPlayer,
    now: vi.fn(() => 0),
    getTransport: vi.fn(),
    getContext: () => ({ decodeAudioData: decode }),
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

/** Holds the next decode until the returned function is called. */
function holdNextDecode(): () => void {
  let finish = () => {};
  decode.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = () => resolve("decoded");
    }),
  );
  return () => finish();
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
    stretch.mockReset().mockResolvedValue("stretched");
    mockDispose.mockClear();
    mockStop.mockClear();
    mockDisconnect.mockClear();
    mockConnect.mockClear();
    mockStart.mockClear();
    vi.mocked(assetByteCache.fetchBytes).mockClear();
    decode.mockClear();
  });

  it("rejects stale in-flight loads after a new session begins", async () => {
    const finishDecode = holdNextDecode();
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const clip = testClip("clip-a");

    const loadPromise = cache.loadSource(clip, 120, session);
    cache.beginSession();
    await vi.waitFor(() => expect(decode).toHaveBeenCalled());
    finishDecode();
    const source = await loadPromise;

    expect(source).toBeNull();
    expect(cache.getLoadedSource("clip-a")).toBeNull();
  });

  it("prunes players when asset path or stretch rate changes", async () => {
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const clip = testClip("clip-a", "assets/old.wav");

    await cache.loadSource(clip, 120, session);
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

    const player = await cache.loadSource(clip, 120, session);
    expect(player).toHaveProperty("buffer", "decoded");

    cache.pruneToActiveClips(
      new Map([["clip-a", { assetPath: clip.assetPath, render: { ...ORIGINAL_AUDIO, stretchRate: 1.125 } }]]),
    );

    const stretched = await cache.loadSource(stretchClip("clip-a"), 120, session);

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

    const first = await cache.loadSource(clip, 120, session);

    const second = await cache.loadSource(clip, 120, session);

    expect(first).toBe(second);
    expect(decode).toHaveBeenCalledOnce();
  });

  it("decodes a file once for all the clips that play it", async () => {
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const clips = ["a", "b", "c"].map((id) => testClip(id, "assets/loop.wav"));

    const sources = await Promise.all(
      clips.map((clip) => cache.loadSource(clip, 120, session)),
    );

    expect(new Set(sources).size).toBe(3);
    expect(decode).toHaveBeenCalledOnce();
    expect(assetByteCache.fetchBytes).toHaveBeenCalledOnce();
  });

  it("wires source to gain and destination once per clip", async () => {
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const clip = testClip("clip-a");
    const destination = { connect: vi.fn() };

    await cache.loadSource(clip, 120, session);

    cache.ensureClipWired("clip-a", "trk-audio", destination as never);
    cache.ensureClipWired("clip-a", "trk-audio", destination as never);

    expect(mockConnect).toHaveBeenCalledTimes(2);
    const clipGain = cache.getClipGain("clip-a");
    expect(mockConnect).toHaveBeenNthCalledWith(1, clipGain);
    expect(mockConnect).toHaveBeenNthCalledWith(2, destination);
  });

  it("invalidates stale in-flight Player when preview switches to stretch first", async () => {
    const finishDecode = holdNextDecode();
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const clip = testClip("clip-a");

    const playerLoad = cache.loadSource(clip, 120, session);
    await vi.waitFor(() => expect(decode).toHaveBeenCalled());
    cache.pruneToActiveClips(
      new Map([["clip-a", { assetPath: clip.assetPath, render: { ...ORIGINAL_AUDIO, stretchRate: 1.125 } }]]),
    );
    const stretched = await cache.loadSource(stretchClip("clip-a"), 120, session);
    finishDecode();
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
    const player = await cache.loadSource(testClip("clip-a"), 120, session);
    finishStretch("stretched");
    await Promise.resolve();

    expect(player).toHaveProperty("buffer", "decoded");
    expect(cache.getLoadedSource("clip-a")).toBe(player);
  });

  it("disconnects clip wiring on stop and resource changes", async () => {
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const clip = testClip("clip-a", "assets/old.wav");
    const destination = { connect: vi.fn() };

    await cache.loadSource(clip, 120, session);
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
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const [first, second] = [
      testClip("clip-a", "assets/one.wav"),
      testClip("clip-a", "assets/two.wav"),
    ];
    await cache.loadSource(first, 120, session);
    vi.mocked(assetByteCache.fetchBytes).mockClear();
    cache.preload([second], 120);
    cache.pruneToActiveClips(
      new Map([["clip-a", { assetPath: first.assetPath, render: ORIGINAL_AUDIO }]]),
    );

    const source = await cache.loadSource(second, 120, session);

    expect(source).not.toBeNull();
    expect(assetByteCache.fetchBytes).toHaveBeenCalledOnce();
    expect(stretch).not.toHaveBeenCalled();
  });

  it("lets go of all audio, also of what is still loading, and loads it again later", async () => {
    const cache = new PlaybackResourceCache();
    const [loaded, late] = [testClip("loaded"), testClip("late")];
    cache.preload([stretchClip("take")], 120);
    await cache.loadSource(loaded, 120, cache.beginSession());
    const finish = holdNextDecode();
    const loading = cache.loadSource(late, 120, cache.getSessionGeneration());

    cache.releaseAudio();
    finish();

    expect(await loading).toBeNull();
    expect(cache.getLoadedSource("loaded")).toBeNull();
    decode.mockClear();
    await cache.loadSource(loaded, 120, cache.getSessionGeneration());
    expect(decode).toHaveBeenCalledOnce();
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

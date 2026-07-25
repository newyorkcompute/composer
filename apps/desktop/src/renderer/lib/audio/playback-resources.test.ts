import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AudioClip } from "@/lib/project";
import { DEFAULT_AUDIO_CLIP_FIELDS } from "@/lib/project/types";

const mockDispose = vi.fn();
const mockStop = vi.fn();
const mockDisconnect = vi.fn();
const mockConnect = vi.fn();

let pendingLoads: Array<() => void> = [];

vi.mock("tone", () => {
  class MockGain {
    gain = {
      cancelScheduledValues: vi.fn(),
      setValueAtTime: vi.fn(),
    };
    dispose = mockDispose;
    disconnect = mockDisconnect;
    connect = mockConnect;
  }

  class MockPlayer {
    loaded = false;
    dispose = mockDispose;
    stop = mockStop;
    disconnect = mockDisconnect;
    connect = mockConnect;

    async load() {
      await new Promise<void>((resolve) => {
        pendingLoads.push(resolve);
      });
      this.loaded = true;
    }
  }

  return {
    Gain: MockGain,
    Player: MockPlayer,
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
  activeAudioClipPaths,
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

function flushPendingLoads(): void {
  const resolves = [...pendingLoads];
  pendingLoads = [];
  for (const resolve of resolves) resolve();
}

async function advancePlayerLoad(): Promise<void> {
  await Promise.resolve();
  flushPendingLoads();
}

describe("activeAudioClipPaths", () => {
  it("maps audio clip ids to asset paths", () => {
    const active = activeAudioClipPaths([
      {
        id: "trk-midi",
        name: "MIDI",
        kind: "midi",
        instrumentId: "basic-synth",
        mute: false,
        solo: false,
        volume: 1,
        pan: 0,
        locked: false,
        clips: [],
      },
      {
        id: "trk-audio",
        name: "Audio",
        kind: "audio",
        mute: false,
        solo: false,
        volume: 1,
        pan: 0,
        locked: false,
        clips: [
          testClip("clip-a", "assets/a.wav"),
          testClip("clip-b", "assets/b.wav"),
        ],
      },
    ]);

    expect(active).toEqual(
      new Map([
        ["clip-a", "assets/a.wav"],
        ["clip-b", "assets/b.wav"],
      ]),
    );
  });
});

describe("PlaybackResourceCache", () => {
  beforeEach(() => {
    pendingLoads = [];
    mockDispose.mockClear();
    mockStop.mockClear();
    mockDisconnect.mockClear();
    mockConnect.mockClear();
    vi.mocked(assetByteCache.getBlobUrl).mockClear();
  });

  it("rejects stale in-flight loads after a new session begins", async () => {
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const clip = testClip("clip-a");

    const loadPromise = cache.loadPlayer(clip, session);
    cache.beginSession();
    await advancePlayerLoad();

    const player = await loadPromise;

    expect(player).toBeNull();
    expect(cache.getLoadedPlayer("clip-a")).toBeNull();
  });

  it("prunes players and gains when clip ids or asset paths change", async () => {
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const clip = testClip("clip-a", "assets/old.wav");

    const loadPromise = cache.loadPlayer(clip, session);
    await advancePlayerLoad();
    await loadPromise;
    cache.getClipGain("clip-a");

    cache.pruneToActiveClips(new Map([["clip-a", "assets/new.wav"]]));

    expect(cache.getLoadedPlayer("clip-a")).toBeNull();
    expect(mockDispose).toHaveBeenCalled();

    cache.pruneToActiveClips(new Map());
    expect(mockDispose.mock.calls.length).toBeGreaterThan(1);
  });

  it("reuses a loaded player when clip id and asset path match", async () => {
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const clip = testClip("clip-a");

    const firstPromise = cache.loadPlayer(clip, session);
    await advancePlayerLoad();
    const first = await firstPromise;

    const second = await cache.loadPlayer(clip, session);

    expect(first).toBe(second);
    expect(pendingLoads).toHaveLength(0);
  });

  it("loads players from shared cached bytes via blob URL", async () => {
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const clip = testClip("clip-a", "assets/a.wav");

    const loadPromise = cache.loadPlayer(clip, session);
    await advancePlayerLoad();
    await loadPromise;

    expect(assetByteCache.getBlobUrl).toHaveBeenCalledWith("default", "assets/a.wav");
    expect(assetByteCache.getBlobUrl).toHaveBeenCalledTimes(1);
  });

  it("wires player to gain and destination once per clip", async () => {
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const clip = testClip("clip-a");
    const destination = { connect: vi.fn() };

    const loadPromise = cache.loadPlayer(clip, session);
    await advancePlayerLoad();
    await loadPromise;

    cache.ensureClipWired("clip-a", "trk-audio", destination as never);
    cache.ensureClipWired("clip-a", "trk-audio", destination as never);
    cache.ensureClipWired("clip-a", "trk-audio", destination as never);

    expect(mockConnect).toHaveBeenCalledTimes(2);
    const clipGain = cache.getClipGain("clip-a");
    expect(mockConnect).toHaveBeenNthCalledWith(1, clipGain);
    expect(mockConnect).toHaveBeenNthCalledWith(2, destination);
    expect(mockDisconnect).not.toHaveBeenCalled();
  });

  it("rewires when the destination track changes", async () => {
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const clip = testClip("clip-a");
    const destinationA = { connect: vi.fn() };
    const destinationB = { connect: vi.fn() };

    const loadPromise = cache.loadPlayer(clip, session);
    await advancePlayerLoad();
    await loadPromise;

    cache.ensureClipWired("clip-a", "trk-a", destinationA as never);
    mockConnect.mockClear();
    mockDisconnect.mockClear();

    cache.ensureClipWired("clip-a", "trk-b", destinationB as never);

    expect(mockDisconnect).toHaveBeenCalledTimes(2);
    expect(mockConnect).toHaveBeenCalledTimes(2);
    expect(mockConnect).toHaveBeenNthCalledWith(2, destinationB);
  });

  it("disconnects clip wiring on stop and asset path change", async () => {
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const clip = testClip("clip-a", "assets/old.wav");
    const destination = { connect: vi.fn() };

    const loadPromise = cache.loadPlayer(clip, session);
    await advancePlayerLoad();
    await loadPromise;
    cache.ensureClipWired("clip-a", "trk-audio", destination as never);
    mockDisconnect.mockClear();

    cache.stopPlayers();
    expect(mockDisconnect).toHaveBeenCalledTimes(2);

    cache.ensureClipWired("clip-a", "trk-audio", destination as never);
    mockDisconnect.mockClear();
    mockConnect.mockClear();

    cache.pruneToActiveClips(new Map([["clip-a", "assets/new.wav"]]));
    expect(mockDisconnect).toHaveBeenCalled();
    expect(mockConnect).not.toHaveBeenCalled();
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AudioClip } from "@/lib/project";
import { DEFAULT_AUDIO_CLIP_FIELDS } from "@/lib/project/types";
import {
  activeAudioClipPaths,
  PlaybackResourceCache,
} from "./playback-resources";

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

describe("activeAudioClipPaths", () => {
  it("maps audio clip ids to asset paths", () => {
    const active = activeAudioClipPaths([
      {
        id: "trk-midi",
        name: "MIDI",
        kind: "midi",
        mute: false,
        solo: false,
        volume: 1,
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
  });

  it("rejects stale in-flight loads after a new session begins", async () => {
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const clip = testClip("clip-a");

    const loadPromise = cache.loadPlayer(clip, session);
    cache.beginSession();
    flushPendingLoads();

    const player = await loadPromise;

    expect(player).toBeNull();
    expect(cache.getLoadedPlayer("clip-a")).toBeNull();
  });

  it("prunes players and gains when clip ids or asset paths change", async () => {
    const cache = new PlaybackResourceCache();
    const session = cache.beginSession();
    const clip = testClip("clip-a", "assets/old.wav");

    const loadPromise = cache.loadPlayer(clip, session);
    flushPendingLoads();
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
    flushPendingLoads();
    const first = await firstPromise;

    const second = await cache.loadPlayer(clip, session);

    expect(first).toBe(second);
    expect(pendingLoads).toHaveLength(0);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const transport = vi.hoisted(() => ({
  bpm: { value: 120 },
  seconds: 0,
  position: 0,
  stop: vi.fn(),
  cancel: vi.fn(),
  start: vi.fn(),
  schedule: vi.fn(() => 1),
  clear: vi.fn(),
}));

vi.mock("tone", () => {
  class MockVolume {
    volume = { value: 0 };
    constructor(_db?: number) {}
    connect() {
      return this;
    }
    toDestination() {
      return this;
    }
    dispose() {}
  }

  class MockPanner {
    pan = { value: 0 };
    constructor(_pan?: number) {}
    connect() {
      return this;
    }
    dispose() {}
  }

  return {
    Volume: MockVolume,
    Panner: MockPanner,
    Gain: class MockGain {
      gain = {
        cancelScheduledValues: vi.fn(),
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
      };
      connect() {
        return this;
      }
      disconnect() {}
      dispose() {}
    },
    PolySynth: class MockPolySynth {
      constructor() {}
      connect() {
        return this;
      }
      triggerAttackRelease() {}
      releaseAll() {}
      dispose() {}
    },
    MembraneSynth: class MockMembraneSynth {
      constructor() {}
      connect() {
        return this;
      }
      triggerAttackRelease() {}
      triggerRelease() {}
      dispose() {}
    },
    NoiseSynth: class MockNoiseSynth {
      constructor() {}
      connect() {
        return this;
      }
      triggerAttackRelease() {}
      triggerRelease() {}
      dispose() {}
    },
    Analyser: class MockAnalyser {
      constructor() {}
      connect() {
        return this;
      }
      getValue() {
        return new Float32Array(256);
      }
      dispose() {}
    },
    Synth: class MockSynth {},
    Frequency: vi.fn((value: number | string) => ({
      toFrequency: () => (typeof value === "number" ? value : 440),
      toNote: () => "C4",
    })),
    getTransport: () => transport,
    gainToDb: (gain: number) => gain,
    now: () => 0,
    start: vi.fn().mockResolvedValue(undefined),
  };
});

import { cloneProject } from "@/lib/project";
import { DEMO_PROJECT } from "@/lib/project/demo";
import { PlaybackRequestState } from "./playback-request-state";
import { PlaybackResourceCache } from "./playback-resources";
import { meterAnimationRunner, playbackEngine } from "./playback-engine";

describe("playbackEngine queries", () => {
  it("exposes playing state and current beat without subscribing", () => {
    expect(typeof playbackEngine.isPlaying()).toBe("boolean");
    expect(typeof playbackEngine.getCurrentBeat()).toBe("number");
    expect(Number.isFinite(playbackEngine.getCurrentBeat())).toBe(true);
  });

  it("returns null meter reads for unknown tracks", () => {
    expect(playbackEngine.readTrackWaveform("missing-track")).toBeNull();
    expect(playbackEngine.getTrackMeterLevels("missing-track")).toBeNull();
    expect(playbackEngine.advanceTrackMeter("missing-track", 16)).toBe(false);
    expect(playbackEngine.isTrackAudibleById("missing-track")).toBe(false);
  });
});

describe("PlaybackRequestState cancellation", () => {
  it("invalidates async play continuations after stop", () => {
    const requests = new PlaybackRequestState();
    const generation = requests.requestPlay();

    expect(requests.isCurrent(generation)).toBe(true);

    requests.cancel();

    expect(requests.isCurrent(generation)).toBe(false);
  });

  it("preserves playback intent across supersede for seek resume", () => {
    const requests = new PlaybackRequestState();
    const initial = requests.requestPlay();

    const shouldResume = requests.supersede();
    const next = requests.requestPlay();

    expect(shouldResume).toBe(true);
    expect(requests.isCurrent(initial)).toBe(false);
    expect(requests.isCurrent(next)).toBe(true);
  });

  it("invalidates pending wrap callbacks after stop", () => {
    const requests = new PlaybackRequestState();
    const wrapGeneration = requests.requestPlay();

    requests.cancel();

    expect(requests.isCurrent(wrapGeneration)).toBe(false);
  });
});

describe("playbackEngine applyMix", () => {
  let beginSession: ReturnType<typeof vi.spyOn>;
  let pruneToActiveClips: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    beginSession = vi.spyOn(PlaybackResourceCache.prototype, "beginSession");
    pruneToActiveClips = vi.spyOn(PlaybackResourceCache.prototype, "pruneToActiveClips");
    playbackEngine.loadProject(cloneProject(DEMO_PROJECT));
    beginSession.mockClear();
    pruneToActiveClips.mockClear();
  });

  it("updates volume and pan without starting a resource session", () => {
    const next = cloneProject(DEMO_PROJECT);
    next.tracks[0].volume = 0.25;
    next.tracks[0].pan = 0.5;
    next.masterVolume = 0.75;

    playbackEngine.applyMix(next);

    expect(beginSession).not.toHaveBeenCalled();
    expect(pruneToActiveClips).not.toHaveBeenCalled();
  });

  it("updates mute and solo without pruning clips", () => {
    const next = cloneProject(DEMO_PROJECT);
    next.tracks[0].mute = true;
    next.tracks[1].solo = true;

    playbackEngine.applyMix(next);

    expect(beginSession).not.toHaveBeenCalled();
    expect(pruneToActiveClips).not.toHaveBeenCalled();
  });

  it("still begins a resource session on full loadProject", () => {
    const next = cloneProject(DEMO_PROJECT);
    next.tempo = 140;

    playbackEngine.loadProject(next);

    expect(beginSession).toHaveBeenCalledTimes(1);
    expect(pruneToActiveClips).toHaveBeenCalledTimes(1);
  });
});

describe("playbackEngine unified RAF", () => {
  const scheduled: Array<(time: number) => void> = [];
  let nextRafId = 0;

  beforeEach(() => {
    scheduled.length = 0;
    nextRafId = 0;
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn((callback: (time: number) => void) => {
        scheduled.push(callback);
        nextRafId += 1;
        return nextRafId;
      }),
    );
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    transport.seconds = 0;
    playbackEngine.stop();
    for (const trackId of meterAnimationRunner.getRegisteredTrackIds()) {
      meterAnimationRunner.unregister(trackId);
    }
  });

  afterEach(() => {
    playbackEngine.stop();
    for (const trackId of meterAnimationRunner.getRegisteredTrackIds()) {
      meterAnimationRunner.unregister(trackId);
    }
    vi.unstubAllGlobals();
  });

  it("runs exactly one RAF loop while playing", async () => {
    const tickFrame = vi.spyOn(meterAnimationRunner, "tickFrame");
    const playingBeats: number[] = [];
    playbackEngine.subscribe((snapshot) => {
      if (snapshot.state === "playing") playingBeats.push(snapshot.currentBeat);
    });

    await playbackEngine.play(cloneProject(DEMO_PROJECT));

    expect(playbackEngine.isPlaying()).toBe(true);
    expect(meterAnimationRunner.isDelegated()).toBe(true);
    expect(meterAnimationRunner.isRunning()).toBe(false);
    expect(scheduled).toHaveLength(1);

    const frame = scheduled.shift();
    expect(frame).toBeTypeOf("function");
    frame!(16);

    expect(playingBeats.length).toBeGreaterThan(0);
    expect(tickFrame).toHaveBeenCalledWith(16);
    expect(scheduled).toHaveLength(1);

    playbackEngine.stop();

    expect(meterAnimationRunner.isDelegated()).toBe(false);
    tickFrame.mockRestore();
  });
});

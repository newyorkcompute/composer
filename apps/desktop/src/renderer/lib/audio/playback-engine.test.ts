import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const transport = vi.hoisted(() => ({
  bpm: { value: 120 },
  seconds: 0,
  getSecondsAtTime: vi.fn(() => 0),
  position: 0,
  stop: vi.fn(),
  cancel: vi.fn(),
  start: vi.fn(),
  scheduleOnce: vi.fn((_callback: (time: number) => void, _time?: number) => 1),
  clear: vi.fn(),
}));

const playbackToneState = vi.hoisted(() => ({
  connectEdges: [] as Array<{ from: string; to: string }>,
  channelInputs: [] as string[],
  polySynthConnectTargets: [] as unknown[],
  reverbReadyState: {
    autoResolve: true,
    resolveQueue: [] as Array<(value: void) => void>,
  },
  eqConstructorReject: false,
  scheduledEvents: [] as Array<{
    id: number;
    time: number;
    callback: (time: number) => void;
  }>,
  nextScheduleId: 1,
}));

const { connectEdges, channelInputs, polySynthConnectTargets, reverbReadyState } =
  playbackToneState;

const metronomeClick = vi.hoisted(() => ({
  prepareMetronomeClickBus: vi.fn(),
  triggerMetronomeClick: vi.fn(),
  disposeMetronomeClickBus: vi.fn(),
}));

vi.mock("./metronome-click", () => metronomeClick);

const outputTimestamp = vi.hoisted(() => ({ contextTime: 0, performanceTime: 0 }));

vi.mock("./live-audio-context", () => ({
  liveAudioContext: () => ({ getOutputTimestamp: () => outputTimestamp }),
}));

vi.mock("tone", () => {
  let nodeCounter = 0;
  function toneId(kind: string): string {
    return `${kind}-${nodeCounter++}`;
  }

  function recordConnect(from: string, target: { id?: string } | undefined): typeof target {
    if (target && typeof target === "object" && "id" in target && target.id) {
      connectEdges.push({ from, to: target.id });
    }
    return target as typeof target;
  }

  class MockVolume {
    id = toneId("Volume");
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
    id = toneId("Panner");
    pan = {
      value: 0,
      cancelScheduledValues: vi.fn(),
      cancelAndHoldAtTime: vi.fn(),
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
    };
    constructor(pan = 0) {
      this.pan.value = pan;
    }
    connect(target: { id?: string }) {
      recordConnect(this.id, target);
      return this;
    }
    dispose() {}
  }

  class MockEffect {
    id = toneId("Effect");
    constructor(public kind: string) {}
    connect(target: { id?: string }) {
      recordConnect(this.id, target);
      return this;
    }
    disconnect() {}
    dispose() {}
  }

  class MockEQ3 extends MockEffect {
    low = { value: 0 };
    mid = { value: 0 };
    high = { value: 0 };
    constructor(params?: { low?: number; mid?: number; high?: number }) {
      if (playbackToneState.eqConstructorReject) throw new Error("eq ctor failed");
      super("EQ3");
      this.id = toneId("EQ3");
      this.low.value = params?.low ?? 0;
      this.mid.value = params?.mid ?? 0;
      this.high.value = params?.high ?? 0;
    }
  }

  class MockCompressor extends MockEffect {
    threshold = { value: 0 };
    ratio = { value: 1 };
    attack = { value: 0.01 };
    release = { value: 0.2 };
    knee = { value: 6 };
    constructor(_params?: Record<string, number>) {
      super("Compressor");
      this.id = toneId("Compressor");
    }
  }

  class MockReverb extends MockEffect {
    decay = 1;
    preDelay = 0;
    wet = { value: 0 };
    ready: Promise<void>;
    generate = vi.fn().mockResolvedValue(undefined);
    constructor(params?: { decay?: number; preDelay?: number; wet?: number }) {
      super("Reverb");
      this.id = toneId("Reverb");
      this.decay = params?.decay ?? 1;
      this.preDelay = params?.preDelay ?? 0;
      this.wet.value = params?.wet ?? 0;
      this.ready = new Promise<void>((resolve) => {
        reverbReadyState.resolveQueue.push(resolve);
        if (reverbReadyState.autoResolve) {
          queueMicrotask(() => resolve());
        }
      });
    }
  }

  return {
    Volume: MockVolume,
    Panner: MockPanner,
    EQ3: MockEQ3,
    Compressor: MockCompressor,
    Reverb: MockReverb,
    Gain: class MockGain {
      id = toneId("Gain");
      gain = {
        cancelScheduledValues: vi.fn(),
        cancelAndHoldAtTime: vi.fn(),
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
      };
      constructor(_value?: number) {
        channelInputs.push(this.id);
      }
      toDestination() {
        return this;
      }
      connect(target?: { id?: string }) {
        recordConnect(this.id, target);
        return this;
      }
      disconnect() {}
      dispose() {}
    },
    PolySynth: class MockPolySynth {
      triggerAttack = vi.fn();
      triggerRelease = vi.fn();
      constructor() {}
      connect(target: unknown) {
        polySynthConnectTargets.push(target);
        return this;
      }
      triggerAttackRelease() {}
      releaseAll() {}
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

import * as Tone from "tone";
import { cloneProject, createEmptyAudioTrack, DEFAULT_AUDIO_CLIP_FIELDS } from "@/lib/project";
import { DEMO_PROJECT } from "@/lib/project/demo";
import {
  getTrackInsertWarnings,
  resetTrackInsertWarningStoreForTests,
} from "./track-insert-warning-store";
import { PlaybackRequestState } from "./playback-request-state";
import { PlaybackResourceCache } from "./playback-resources";
import { meterAnimationRunner, playbackEngine } from "./playback-engine";

transport.scheduleOnce.mockImplementation((callback: (time: number) => void, time?: number) => {
  const id = playbackToneState.nextScheduleId++;
  playbackToneState.scheduledEvents.push({
    id,
    time: typeof time === "number" ? time : 0,
    callback,
  });
  return id;
});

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

describe("playbackEngine heard position", () => {
  beforeEach(() => {
    vi.spyOn(performance, "now").mockReturnValue(5000);
    // What the audio clock calls 2 s left the speakers at 5000 ms.
    Object.assign(outputTimestamp, { contextTime: 2, performanceTime: 5000 });
  });

  afterEach(() => {
    playbackEngine.stop();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    transport.getSecondsAtTime.mockReset().mockReturnValue(0);
  });

  it("is null while stopped", () => {
    expect(playbackEngine.getHeardPosition()).toBeNull();
  });

  it("follows the speakers, which lag behind the transport", async () => {
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    await playbackEngine.play({ ...cloneProject(DEMO_PROJECT), tempo: 120 }, 4);

    // The clock reads 0 s, so a transport 0.5 s in started at -0.5 s: heard 2.5 s ago.
    transport.getSecondsAtTime.mockReturnValue(0.5);
    expect(playbackEngine.getHeardPosition()).toEqual({ beat: 9, heardAtMs: 5000 });
  });

  it("waits at the start until the start is heard", async () => {
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    await playbackEngine.play({ ...cloneProject(DEMO_PROJECT), tempo: 120 }, 4);

    // The transport starts at 0 s, but the speakers are still 0.25 s short of it.
    outputTimestamp.contextTime = -0.25;
    expect(playbackEngine.getHeardPosition()).toEqual({ beat: 4, heardAtMs: 5250 });
  });
});

describe("playbackEngine piano-roll audition", () => {
  beforeEach(() => {
    playbackEngine.loadProject(cloneProject(DEMO_PROJECT));
  });

  afterEach(() => {
    playbackEngine.stop();
  });

  it("triggers note on and off for an audible MIDI track", async () => {
    const leadTrack = DEMO_PROJECT.tracks.find((track) => track.id === "trk-lead");
    expect(leadTrack).toBeDefined();

    await playbackEngine.auditionMidiNoteOn(leadTrack!.id, 60);
    playbackEngine.auditionMidiNoteOff(leadTrack!.id, 60);

    const { poly: synths } = (
      playbackEngine as unknown as { synths: { poly: Map<string, MockPolySynthLike> } }
    ).synths;
    const leadSynth = synths.get("trk-lead");
    expect(leadSynth?.triggerAttack).toHaveBeenCalled();
    expect(leadSynth?.triggerRelease).toHaveBeenCalled();
  });

  it("does not audition muted tracks", async () => {
    const midiTrack = DEMO_PROJECT.tracks.find((track) => track.kind === "midi");
    expect(midiTrack).toBeDefined();
    const project = cloneProject(DEMO_PROJECT);
    const mutedProject: typeof project = {
      ...project,
      tracks: project.tracks.map((track) =>
        track.id === midiTrack!.id ? { ...track, mute: true } : track,
      ),
    };

    playbackEngine.loadProject(mutedProject);
    await playbackEngine.auditionMidiNoteOn(midiTrack!.id, 60);

    const { poly: synths } = (
      playbackEngine as unknown as { synths: { poly: Map<string, MockPolySynthLike> } }
    ).synths;
    expect([...synths.values()].every((synth) => synth.triggerAttack.mock.calls.length === 0)).toBe(
      true,
    );
  });
});

type MockPolySynthLike = {
  triggerAttack: ReturnType<typeof vi.fn>;
  triggerRelease: ReturnType<typeof vi.fn>;
};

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
    connectEdges.length = 0;
    channelInputs.length = 0;
    polySynthConnectTargets.length = 0;
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn(() => 1),
    );
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    playbackEngine.loadProject(cloneProject(DEMO_PROJECT));
    beginSession.mockClear();
    pruneToActiveClips.mockClear();
  });

  afterEach(() => {
    playbackEngine.stop();
    vi.unstubAllGlobals();
  });

  it("updates volume and pan without starting a resource session", () => {
    const next = cloneProject(DEMO_PROJECT);
    next.tracks[0].volume = 0.25;
    next.tracks[0].pan = 0.5;
    next.masterVolume = 0.75;

    playbackEngine.applyMix(next);

    expect(beginSession).not.toHaveBeenCalled();
    expect(pruneToActiveClips).not.toHaveBeenCalled();
    expect(transport.start).not.toHaveBeenCalled();
  });

  it("reschedules automation without restarting resources while playing", () => {
    playbackEngine.loadProject(cloneProject(DEMO_PROJECT));
    transport.start.mockClear();
    void playbackEngine.play(cloneProject(DEMO_PROJECT), 0);
    transport.start.mockClear();
    beginSession.mockClear();
    pruneToActiveClips.mockClear();

    const next = cloneProject(DEMO_PROJECT);
    next.tracks[0].automation = [
      {
        target: "track.volume",
        enabled: true,
        interpolation: "linear",
        points: [{ id: "ap-1", beat: 2, value: 0.4 }],
      },
    ];
    playbackEngine.applyMix(next);

    expect(beginSession).not.toHaveBeenCalled();
    expect(pruneToActiveClips).not.toHaveBeenCalled();
    expect(transport.start).not.toHaveBeenCalled();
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

  it("reschedules playback when tempo changes while playing", async () => {
    await playbackEngine.play(cloneProject(DEMO_PROJECT), 0);
    transport.scheduleOnce.mockClear();
    transport.start.mockClear();

    const next = cloneProject(DEMO_PROJECT);
    next.tempo = 140;
    playbackEngine.loadProject(next);

    expect(transport.bpm.value).toBe(140);
    await vi.waitFor(() => {
      expect(transport.scheduleOnce).toHaveBeenCalled();
    });
  });

  it("updates insert params without starting a resource session", () => {
    const next = cloneProject(DEMO_PROJECT);
    next.tracks[0].inserts = {
      ...next.tracks[0].inserts,
      eq: { ...next.tracks[0].inserts.eq, bypass: false, lowDb: 4 },
    };

    playbackEngine.applyMix(next);

    expect(beginSession).not.toHaveBeenCalled();
    expect(pruneToActiveClips).not.toHaveBeenCalled();
  });
});

describe("playbackEngine insert chain wiring", () => {
  beforeEach(() => {
    playbackEngine.dispose();
    connectEdges.length = 0;
    channelInputs.length = 0;
    polySynthConnectTargets.length = 0;
    reverbReadyState.autoResolve = true;
    reverbReadyState.resolveQueue.length = 0;
    playbackToneState.eqConstructorReject = false;
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn(() => 1),
    );
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
  });

  afterEach(() => {
    playbackEngine.stop();
    vi.unstubAllGlobals();
  });

  it("routes instruments through inserts, panner, automation gain, and audibility volume", async () => {
    const project = cloneProject(DEMO_PROJECT);
    project.lengthBars = 1;
    const track = project.tracks.find((candidate) => candidate.id === "trk-chords")!;
    track.inserts = {
      ...track.inserts,
      eq: { ...track.inserts.eq, bypass: false },
      compressor: { ...track.inserts.compressor, bypass: false },
      reverb: { ...track.inserts.reverb, bypass: false, wet: 0.3 },
    };
    track.clips = [
      {
        id: "clip-chords-test",
        trackId: track.id,
        name: "Test",
        startBeat: 0,
        durationBeats: 4,
        locked: false,
        notes: [{ id: "n-test", pitch: 60, startBeat: 0, durationBeats: 1, velocity: 100 }],
      },
    ];

    channelInputs.length = 0;
    connectEdges.length = 0;
    polySynthConnectTargets.length = 0;
    playbackEngine.loadProject(project);
    const trackInputId = channelInputs.find((id) =>
      connectEdges.some((edge) => edge.from === id && edge.to.startsWith("EQ3-")),
    );
    expect(trackInputId).toBeTruthy();

    const outputGain = connectEdges.find((edge) => edge.from.startsWith("Reverb-"))?.to;
    expect(outputGain).toBeTruthy();
    expect(connectEdges.some((edge) => edge.from === trackInputId && edge.to === outputGain)).toBe(false);
    expect(connectEdges.some((edge) => edge.from === trackInputId && edge.to.startsWith("EQ3-"))).toBe(true);
    expect(connectEdges.some((edge) => edge.from === outputGain && edge.to.startsWith("Panner-"))).toBe(true);

    const next = cloneProject(project);
    const nextTrack = next.tracks.find((candidate) => candidate.id === "trk-chords")!;
    nextTrack.inserts = {
      ...nextTrack.inserts,
      eq: { ...nextTrack.inserts.eq, lowDb: 3 },
    };
    playbackEngine.applyMix(next);
    expect(
      channelInputs.some((id) =>
        id === trackInputId &&
        connectEdges.some((edge) => edge.from === id && edge.to.startsWith("EQ3-")),
      ),
    ).toBe(true);
  });

  it("keeps output→panner connected after insert topology rebuild", () => {
    const project = cloneProject(DEMO_PROJECT);
    const track = project.tracks.find((candidate) => candidate.id === "trk-chords")!;
    track.inserts = {
      ...track.inserts,
      eq: { ...track.inserts.eq, bypass: false },
    };

    channelInputs.length = 0;
    connectEdges.length = 0;
    playbackEngine.loadProject(project);
    const outputGain = connectEdges.find((edge) => edge.from.startsWith("EQ3-"))?.to;
    expect(outputGain).toBeTruthy();
    expect(connectEdges.filter((edge) => edge.from === outputGain && edge.to.startsWith("Panner-"))).toHaveLength(1);

    const next = cloneProject(project);
    const nextTrack = next.tracks.find((candidate) => candidate.id === "trk-chords")!;
    nextTrack.inserts = {
      ...nextTrack.inserts,
      eq: { ...nextTrack.inserts.eq, bypass: true },
    };
    playbackEngine.applyMix(next);

    expect(connectEdges.filter((edge) => edge.from === outputGain && edge.to.startsWith("Panner-"))).toHaveLength(1);
    const trackInputId = channelInputs.find((id) =>
      connectEdges.some((edge) => edge.from === id && edge.to === outputGain),
    );
    expect(trackInputId).toBeTruthy();
  });

  it("keeps reverb dry during applyMix until ready resolves without restarting resources", async () => {
    reverbReadyState.autoResolve = false;
    const project = cloneProject(DEMO_PROJECT);
    const track = project.tracks.find((candidate) => candidate.id === "trk-chords")!;
    track.inserts = {
      ...track.inserts,
      reverb: { ...track.inserts.reverb, bypass: false, wet: 0.45 },
    };

    playbackEngine.loadProject(project);

    const channel = (playbackEngine as unknown as {
      trackChannels: Map<string, { insertChain: { nodes: { reverb: { wet: { value: number } } | null } } }>;
    }).trackChannels.get(track.id);
    expect(channel?.insertChain.nodes.reverb?.wet.value).toBe(0);

    reverbReadyState.resolveQueue.shift()?.();
    await Promise.resolve();

    expect(channel?.insertChain.nodes.reverb?.wet.value).toBe(0.45);

    const next = cloneProject(project);
    next.tracks[0].volume = 0.5;
    playbackEngine.applyMix(next);
    expect(channel?.insertChain.nodes.reverb?.wet.value).toBe(0.45);
  });

  it("publishes insert warnings independently per track", () => {
    resetTrackInsertWarningStoreForTests();
    playbackToneState.eqConstructorReject = true;

    const project = cloneProject(DEMO_PROJECT);
    for (const track of project.tracks) {
      track.inserts = {
        ...track.inserts,
        eq: { ...track.inserts.eq, bypass: false },
      };
    }

    playbackEngine.loadProject(project);

    const warnedTrackIds = project.tracks
      .map((track) => track.id)
      .filter((trackId) => getTrackInsertWarnings(trackId).length > 0);

    expect(warnedTrackIds.length).toBeGreaterThanOrEqual(2);
    playbackToneState.eqConstructorReject = false;
  });

  it("clears warnings when a track is removed from the project", () => {
    resetTrackInsertWarningStoreForTests();
    playbackToneState.eqConstructorReject = true;

    const project = cloneProject(DEMO_PROJECT);
    project.tracks[0]!.inserts = {
      ...project.tracks[0]!.inserts,
      eq: { ...project.tracks[0]!.inserts.eq, bypass: false },
    };
    playbackEngine.loadProject(project);

    const removedTrackId = project.tracks[0]!.id;
    expect(getTrackInsertWarnings(removedTrackId).length).toBeGreaterThan(0);

    const next = cloneProject(project);
    next.tracks = next.tracks.filter((track) => track.id !== removedTrackId);
    playbackEngine.loadProject(next);

    expect(getTrackInsertWarnings(removedTrackId)).toHaveLength(0);
    playbackToneState.eqConstructorReject = false;
  });

  it("clears all warnings when switching to a different project", () => {
    resetTrackInsertWarningStoreForTests();
    playbackToneState.eqConstructorReject = true;

    const project = cloneProject(DEMO_PROJECT);
    project.tracks[0]!.inserts = {
      ...project.tracks[0]!.inserts,
      eq: { ...project.tracks[0]!.inserts.eq, bypass: false },
    };
    playbackEngine.loadProject(project);
    expect(getTrackInsertWarnings(project.tracks[0]!.id).length).toBeGreaterThan(0);

    const otherProject = cloneProject(DEMO_PROJECT);
    otherProject.id = "proj-other";
    playbackEngine.loadProject(otherProject);

    expect(getTrackInsertWarnings(project.tracks[0]!.id)).toHaveLength(0);
    playbackToneState.eqConstructorReject = false;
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

describe("playbackEngine metronome", () => {
  beforeEach(() => {
    playbackEngine.dispose();
    playbackEngine.setMetronomeEnabled(false);
    transport.seconds = 0;
    transport.clear.mockClear();
    metronomeClick.prepareMetronomeClickBus.mockClear();
    metronomeClick.triggerMetronomeClick.mockClear();
    metronomeClick.disposeMetronomeClickBus.mockClear();
    playbackToneState.scheduledEvents.length = 0;
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn(() => 1),
    );
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
  });

  afterEach(() => {
    playbackEngine.setMetronomeEnabled(false);
    playbackEngine.stop();
    transport.seconds = 0;
    vi.unstubAllGlobals();
  });

  function clickCallsFrom(startIndex: number): Array<{ time: number; accent: boolean }> {
    const calls: Array<{ time: number; accent: boolean }> = [];
    metronomeClick.triggerMetronomeClick.mockImplementation((time: number, accent: boolean) => {
      calls.push({ time, accent });
    });
    for (const event of playbackToneState.scheduledEvents.slice(startIndex)) {
      if (!event.callback.toString().includes("triggerMetronomeClick")) continue;
      event.callback(10 + event.time);
    }
    return calls;
  }

  it("stays off until enabled and then clicks every beat with an accent on beat 1", async () => {
    const project = cloneProject(DEMO_PROJECT);
    project.tempo = 120;
    project.lengthBars = 2;

    await playbackEngine.play(project, 0);
    expect(clickCallsFrom(0)).toEqual([]);
    playbackEngine.stop();

    playbackToneState.scheduledEvents.length = 0;
    metronomeClick.triggerMetronomeClick.mockClear();
    playbackEngine.setMetronomeEnabled(true);
    const scheduledBeforePlay = playbackToneState.scheduledEvents.length;
    await playbackEngine.play(project, 0);

    expect(metronomeClick.prepareMetronomeClickBus).toHaveBeenCalled();
    expect(clickCallsFrom(scheduledBeforePlay)).toEqual([
      { time: 10, accent: true },
      { time: 10.5, accent: false },
      { time: 10.5 + 0.5, accent: false },
      { time: 11.5, accent: false },
      { time: 12, accent: true },
      { time: 12.5, accent: false },
      { time: 13, accent: false },
      { time: 13.5, accent: false },
    ]);
  });

  it("schedules only the beats still ahead when enabled during playback", async () => {
    const project = cloneProject(DEMO_PROJECT);
    project.tempo = 120;
    project.lengthBars = 2;
    await playbackEngine.play(project, 0);
    playbackToneState.scheduledEvents.length = 0;
    transport.seconds = 1;

    playbackEngine.setMetronomeEnabled(true);

    expect(clickCallsFrom(0).map((click) => [click.time - 10, click.accent])).toEqual([
      [1, false],
      [1.5, false],
      [2, true],
      [2.5, false],
      [3, false],
      [3.5, false],
    ]);
  });

  it("counts in with the metronome off, and starts the song after it", async () => {
    vi.spyOn(performance, "now").mockReturnValue(0);
    Object.assign(outputTimestamp, { contextTime: 0, performanceTime: 0 });
    const project = cloneProject(DEMO_PROJECT);
    project.tempo = 120;
    project.lengthBars = 4;

    await playbackEngine.play(project, 5, 4);

    expect(clickCallsFrom(0)).toEqual([
      { time: 10, accent: true },
      { time: 10.5, accent: false },
      { time: 11, accent: false },
      { time: 11.5, accent: false },
    ]);
    expect(playbackEngine.getHeardPosition()).toEqual({ beat: 5, heardAtMs: 2000 });
    // The project is 16 beats long, so it ends 11 beats after the count-in.
    expect(playbackToneState.scheduledEvents.map((event) => event.time)).toContain(7.5);
    vi.mocked(performance.now).mockRestore();
  });

  it("clears scheduled clicks when the metronome is turned off", async () => {
    const project = cloneProject(DEMO_PROJECT);
    project.tempo = 120;
    project.lengthBars = 2;
    playbackEngine.setMetronomeEnabled(true);
    await playbackEngine.play(project, 0);
    const clickIds = playbackToneState.scheduledEvents
      .filter((event) => event.callback.toString().includes("triggerMetronomeClick"))
      .map((event) => event.id);
    expect(clickIds.length).toBeGreaterThan(0);
    transport.clear.mockClear();

    playbackEngine.setMetronomeEnabled(false);

    for (const id of clickIds) {
      expect(transport.clear).toHaveBeenCalledWith(id);
    }
    playbackToneState.scheduledEvents.length = 0;
    expect(clickCallsFrom(0)).toEqual([]);
  });
});

describe("playbackEngine play control", () => {
  beforeEach(() => {
    playbackEngine.dispose();
    transport.start.mockClear();
    transport.stop.mockClear();
    playbackToneState.scheduledEvents.length = 0;
    vi.mocked(Tone.start).mockResolvedValue(undefined);
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
  });

  afterEach(() => {
    playbackEngine.stop();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("stays stopped when Tone.start is rejected", async () => {
    vi.mocked(Tone.start).mockRejectedValueOnce(new Error("audio context blocked"));

    await playbackEngine.play(cloneProject(DEMO_PROJECT));

    expect(playbackEngine.isPlaying()).toBe(false);
    expect(transport.start).not.toHaveBeenCalled();
  });

  it("does not enter playing state when stopped during initial preload", async () => {
    let releaseLoad: (() => void) | undefined;
    const blockedLoad = new Promise<null>((resolve) => {
      releaseLoad = () => resolve(null);
    });
    vi.spyOn(PlaybackResourceCache.prototype, "loadSource").mockReturnValue(blockedLoad);

    const audioTrack = createEmptyAudioTrack("Preload Lane");
    const project = cloneProject(DEMO_PROJECT);
    project.tracks = [
      ...project.tracks,
      {
        ...audioTrack,
        clips: [
          {
            id: "clip-preload",
            trackId: audioTrack.id,
            name: "Stem",
            startBeat: 0,
            durationBeats: 4,
            assetPath: "assets/preload.mp3",
            locked: false,
            ...DEFAULT_AUDIO_CLIP_FIELDS,
          },
        ],
      },
    ];

    void playbackEngine.play(project, 0);
    await Promise.resolve();
    playbackEngine.stop();
    releaseLoad?.();

    expect(playbackEngine.isPlaying()).toBe(false);
  });

  it("updates the playhead without restarting transport when stopped", () => {
    const project = cloneProject(DEMO_PROJECT);
    playbackEngine.loadProject(project);
    const startCallsBeforeSeek = transport.start.mock.calls.length;

    playbackEngine.seek(8);

    expect(playbackEngine.isPlaying()).toBe(false);
    expect(playbackEngine.getCurrentBeat()).toBe(8);
    expect(transport.start.mock.calls.length).toBe(startCallsBeforeSeek);
  });
});

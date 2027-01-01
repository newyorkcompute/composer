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
  eqConstructorReject: false,
  scheduledEvents: [] as Array<{
    id: number;
    time: number;
    callback: (time: number) => void;
  }>,
  nextScheduleId: 1,
}));

const { connectEdges, channelInputs } =
  playbackToneState;

const metronomeClick = vi.hoisted(() => ({
  prepareMetronomeClickBus: vi.fn(),
  triggerMetronomeClick: vi.fn(),
  disposeMetronomeClickBus: vi.fn(),
}));

vi.mock("./metronome-click", () => metronomeClick);

const outputTimestamp = vi.hoisted(() => ({ contextTime: 0, performanceTime: 0 }));

const audioClock = vi.hoisted(() => ({ currentTime: 0 }));

const setSinkId = vi.hoisted(() => vi.fn(async (_deviceId: string) => {}));

vi.mock("./live-audio-context", () => ({
  liveAudioContext: () => ({ ...audioClock, getOutputTimestamp: () => outputTimestamp, setSinkId }),
}));

vi.mock("./note-player", () => ({
  loadInstruments: async () => undefined,
  NotePlayer: class {
    noteOn = vi.fn();
    noteOff = vi.fn();
    stop() {}
  },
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
    pan = {};
    connect(target: { id?: string }) {
      recordConnect(this.id, target);
      return this;
    }
    dispose() {}
  }

  class MockSignal {
    cancelScheduledValues = vi.fn();
    cancelAndHoldAtTime = vi.fn();
    setValueAtTime = vi.fn();
    linearRampToValueAtTime = vi.fn();
    constructor(public value = 0) {}
    connect() {
      return this;
    }
    dispose() {}
  }

  class MockDelay {
    delayTime = { value: 0 };
    connect() {
      return this;
    }
    dispose() {}
  }

  class MockWaveShaper {
    connect() {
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

  const param = (value = 0) => ({
    value,
    linearRampTo(next: number) {
      this.value = next;
    },
  });

  class MockBiquadFilter extends MockEffect {
    frequency = param();
    gain = param();
    Q = param();
    constructor() {
      if (playbackToneState.eqConstructorReject) throw new Error("eq ctor failed");
      super("BiquadFilter");
      this.id = toneId("BiquadFilter");
    }
  }

  class MockCompressor extends MockEffect {
    threshold = param();
    ratio = param();
    attack = param();
    release = param();
    knee = param();
    constructor() {
      super("Compressor");
      this.id = toneId("Compressor");
    }
  }

  class MockCrossFade {
    fade = param();
    output = new MockEffect("Mix");
    a = new MockEffect("Dry");
    b = new MockEffect("Wet");
    constructor() {
      this.output.id = toneId("Mix");
      this.a.id = toneId("Dry");
      this.a.connect(this.output);
    }
    dispose() {}
  }

  class MockReverb extends MockEffect {
    ready = Promise.resolve();
    constructor() {
      super("Reverb");
      this.id = toneId("Reverb");
    }
  }

  return {
    Volume: MockVolume,
    Panner: MockPanner,
    Signal: MockSignal,
    Delay: MockDelay,
    WaveShaper: MockWaveShaper,
    immediate: () => 0,
    BiquadFilter: MockBiquadFilter,
    Compressor: MockCompressor,
    Reverb: MockReverb,
    CrossFade: MockCrossFade,
    Gain: class MockGain {
      id = toneId("Gain");
      gain = {
        ...param(1),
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
    getTransport: () => transport,
    gainToDb: (gain: number) => gain,
    now: () => 0,
    getContext: () => ({ sampleRate: 48_000 }),
    start: vi.fn().mockResolvedValue(undefined),
  };
});

import * as Tone from "tone";
import { createTrackInsert } from "@composer/song/track-inserts";
import {
  barsToBeats,
  cloneProject,
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
} from "@composer/song";
import { DEMO_PROJECT } from "@composer/song/demo";
import {
  getTrackInsertWarnings,
  resetTrackInsertWarningStoreForTests,
} from "./track-insert-warning-store";
import { PlaybackResourceCache } from "./playback-resources";
import { meterAnimationRunner } from "@composer/ui/meter-animation-runner";
import { PlaybackMaster } from "./playback-master";
import { playbackEngine } from "./playback-engine";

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
  it("returns null meter reads for unknown tracks", () => {
    expect(playbackEngine.readTrackWaveform("missing-track")).toBeNull();
    expect(playbackEngine.getMeterLevels("missing-track")).toBeNull();
    expect(playbackEngine.advanceMeter("missing-track", 16)).toBe(false);
    expect(playbackEngine.isTrackAudibleById("missing-track")).toBe(false);
  });
});

describe("playbackEngine output", () => {
  const usb = { deviceId: "usb", label: "USB headphones" };

  beforeEach(() => {
    vi.mocked(Tone.start).mockClear();
    setSinkId.mockClear();
  });

  afterEach(() => {
    audioClock.currentTime = 0;
  });

  it("falls back to the system default when the chosen output can't be opened", async () => {
    setSinkId.mockRejectedValueOnce(new DOMException("in use", "AbortError"));
    playbackEngine.setOutput(usb);
    await vi.waitFor(() => expect(setSinkId.mock.calls).toEqual([["usb"], [""]]));
  });

  it("keeps a newer choice when an older one can't be opened", async () => {
    audioClock.currentTime = 1;
    const opening = Promise.withResolvers<void>();
    setSinkId.mockReturnValueOnce(opening.promise);
    playbackEngine.setOutput(usb);
    playbackEngine.setOutput({ deviceId: "speakers", label: "Speakers" });
    opening.reject(new DOMException("in use", "AbortError"));
    await vi.waitFor(() => expect(Tone.start).toHaveBeenCalledTimes(2));
    expect(setSinkId.mock.calls).toEqual([["usb"], ["speakers"]]);
  });

  it("goes on through the system default once the chosen output is unplugged", async () => {
    audioClock.currentTime = 1;
    playbackEngine.setOutput(null);
    await vi.waitFor(() => expect(Tone.start).toHaveBeenCalledOnce());
  });

  it("doesn't start audio that has never played", async () => {
    playbackEngine.setOutput(null);
    await vi.waitFor(() => expect(setSinkId).toHaveBeenCalledOnce());
    await Promise.resolve();
    expect(Tone.start).not.toHaveBeenCalled();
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
    expect(playbackEngine.getHeardPosition()).toEqual({
      beat: 9,
      unwrappedBeat: 9,
      heardAtMs: 5000,
    });
    expect(playbackEngine.getCurrentBeat()).toBe(9);
  });

  it("stops where the listener has got to", async () => {
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    await playbackEngine.play({ ...cloneProject(DEMO_PROJECT), tempo: 120 }, 4);
    transport.getSecondsAtTime.mockReturnValue(0.5);

    playbackEngine.stop();

    expect(playbackEngine.getCurrentBeat()).toBe(9);
  });

  it("ends at the end of the song, though its last moment is still to be heard", async () => {
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    await playbackEngine.play({ ...cloneProject(DEMO_PROJECT), tempo: 120, lengthBars: 4 }, 4);
    transport.getSecondsAtTime.mockReturnValue(3.5);
    const end = playbackToneState.scheduledEvents.findLast(({ time }) => time === 6)!;

    end.callback(6);

    expect(playbackEngine.isPlaying()).toBe(false);
    expect(playbackEngine.getCurrentBeat()).toBe(16);
  });

  it("lets a fade-out go once it is stopped or a key is played, but not at the end", async () => {
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const letGo = vi.spyOn(PlaybackMaster.prototype, "stopAutomation");
    const playToEnd = async () => {
      playbackToneState.scheduledEvents.length = 0;
      await playbackEngine.play({ ...cloneProject(DEMO_PROJECT), tempo: 120, lengthBars: 4 }, 4);
      letGo.mockClear();
      playbackToneState.scheduledEvents.findLast(({ time }) => time === 6)!.callback(6);
    };

    await playToEnd();
    expect(letGo).not.toHaveBeenCalled();
    playbackEngine.stop();
    expect(letGo).toHaveBeenCalled();

    await playToEnd();
    expect(letGo).not.toHaveBeenCalled();
    playbackEngine.auditionMidiNoteOn("trk-chords", 60, 100);
    expect(letGo).toHaveBeenCalled();
  });

  it("waits at the start while the speakers have not had any sound yet", async () => {
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    Object.assign(outputTimestamp, { contextTime: 0, performanceTime: 0 });

    await playbackEngine.play({ ...cloneProject(DEMO_PROJECT), tempo: 120 }, 4);

    expect(playbackEngine.getCurrentBeat()).toBe(4);
  });

  it("counts on past the end of a cycle", async () => {
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    playbackEngine.setCycleConfig(true, { startBeat: 4, endBeat: 8 });
    await playbackEngine.play({ ...cloneProject(DEMO_PROJECT), tempo: 120 }, 4);

    transport.getSecondsAtTime.mockReturnValue(0.5);
    expect(playbackEngine.getHeardPosition()).toMatchObject({ beat: 5, unwrappedBeat: 9 });
    playbackEngine.setCycleConfig(false, null);
  });

  it("gets its whole cycle back when a shortened song is made longer again", () => {
    const project = cloneProject(DEMO_PROJECT);
    const cycle = { startBeat: 16, endBeat: 32 };
    playbackEngine.setCycleConfig(true, cycle);
    for (const lengthBars of [4, 6, 8]) playbackEngine.loadProject({ ...project, lengthBars });
    expect(playbackEngine.getActiveCycle()).toEqual(cycle);
    playbackEngine.setCycleConfig(false, null);
  });

  it("waits at the start until the start is heard", async () => {
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    await playbackEngine.play({ ...cloneProject(DEMO_PROJECT), tempo: 120 }, 4);

    // The transport starts at 0 s, but the speakers are still 0.25 s short of it.
    outputTimestamp.contextTime = -0.25;
    expect(playbackEngine.getHeardPosition()).toEqual({
      beat: 4,
      unwrappedBeat: 4,
      heardAtMs: 5250,
    });
  });
});

describe("playbackEngine piano-roll audition", () => {
  beforeEach(() => {
    playbackEngine.loadProject(cloneProject(DEMO_PROJECT));
  });

  afterEach(() => {
    playbackEngine.stop();
  });

  it("triggers note on and off for an audible MIDI track", () => {
    const leadTrack = DEMO_PROJECT.tracks.find((track) => track.id === "trk-lead");
    expect(leadTrack).toBeDefined();

    playbackEngine.auditionMidiNoteOn(leadTrack!.id, 60);
    playbackEngine.auditionMidiNoteOff(leadTrack!.id, 60);

    const { pitched: synths } = (
      playbackEngine as unknown as { auditionSynths: { pitched: Map<string, FakeNotePlayer> } }
    ).auditionSynths;
    const leadSynth = synths.get("trk-lead");
    expect(leadSynth?.noteOn).toHaveBeenCalled();
    expect(leadSynth?.noteOff).toHaveBeenCalled();
  });

  it("does not audition muted tracks", () => {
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
    playbackEngine.auditionMidiNoteOn(midiTrack!.id, 60);

    const { pitched: synths } = (
      playbackEngine as unknown as { auditionSynths: { pitched: Map<string, FakeNotePlayer> } }
    ).auditionSynths;
    expect([...synths.values()].every((synth) => synth.noteOn.mock.calls.length === 0)).toBe(
      true,
    );
  });
});

describe("playbackEngine notes held by hand", () => {
  const trackId = "trk-lead";
  const heldSynth = () =>
    (
      playbackEngine as unknown as { auditionSynths: { pitched: Map<string, FakeNotePlayer> } }
    ).auditionSynths.pitched.get(trackId);

  beforeEach(() => playbackEngine.loadProject(cloneProject(DEMO_PROJECT)));
  afterEach(() => playbackEngine.stop());

  it("starts right away, without the time the song schedules ahead", () => {
    const now = vi.spyOn(Tone, "now").mockReturnValue(5.1);
    const immediate = vi.spyOn(Tone, "immediate").mockReturnValue(5);
    playbackEngine.auditionMidiNoteOn(trackId, 60, 127);
    expect(heldSynth()?.noteOn).toHaveBeenLastCalledWith(60, 5, 1);
    now.mockRestore();
    immediate.mockRestore();
  });

  it("lets go of a note whose track was muted while it was held", () => {
    playbackEngine.auditionMidiNoteOn(trackId, 60);
    const release = heldSynth()!.noteOff;
    release.mockClear();
    const project = cloneProject(DEMO_PROJECT);
    playbackEngine.applyMix({
      ...project,
      tracks: project.tracks.map((track) =>
        track.id === trackId ? { ...track, mute: true } : track,
      ),
    });
    playbackEngine.auditionMidiNoteOff(trackId, 60);
    expect(release).toHaveBeenCalledOnce();
  });
});

type FakeNotePlayer = {
  noteOn: ReturnType<typeof vi.fn>;
  noteOff: ReturnType<typeof vi.fn>;
};

describe("playbackEngine applyMix", () => {
  let beginSession: ReturnType<typeof vi.spyOn>;
  let pruneToActiveClips: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    beginSession = vi.spyOn(PlaybackResourceCache.prototype, "beginSession");
    pruneToActiveClips = vi.spyOn(PlaybackResourceCache.prototype, "pruneToActiveClips");
    connectEdges.length = 0;
    channelInputs.length = 0;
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
});

describe("playbackEngine insert chain wiring", () => {
  beforeEach(() => {
    playbackEngine.dispose();
    connectEdges.length = 0;
    channelInputs.length = 0;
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
    track.inserts = [
      createTrackInsert("eq", "eq"),
      createTrackInsert("compressor", "compressor"),
      createTrackInsert("reverb", "reverb"),
    ];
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
    playbackEngine.loadProject(project);
    const trackInputId = channelInputs.find((id) =>
      connectEdges.some((edge) => edge.from === id && edge.to.startsWith("BiquadFilter-")),
    );
    expect(trackInputId).toBeTruthy();

    const follow = (id: string): string[] => {
      const next = connectEdges.find((edge) => edge.from === id)?.to;
      return next ? [next.split("-")[0]!, ...follow(next)] : [];
    };
    expect(follow(trackInputId!).filter((kind) => kind !== "Gain").slice(0, 8)).toEqual([
      ...Array(4).fill("BiquadFilter"),
      "Compressor",
      "Dry",
      "Mix",
      "Panner",
    ]);
  });

  it("plays a dragged setting at once, and the project's again when it is next applied", () => {
    const project = cloneProject(DEMO_PROJECT);
    const track = project.tracks[0]!;
    track.inserts = [createTrackInsert("eq", "eq")];
    playbackEngine.loadProject(project);
    const { insertChain } = (
      playbackEngine as unknown as {
        trackChannels: Map<string, { insertChain: { sync: (inserts: unknown) => void } }>;
      }
    ).trackChannels.get(track.id)!;
    const sync = vi.spyOn(insertChain, "sync");

    const dragged = [{ ...createTrackInsert("eq", "eq"), lowDb: 5 }];
    playbackEngine.previewInserts(track.id, dragged);
    expect(sync).toHaveBeenLastCalledWith(dragged, 60 / project.tempo);

    playbackEngine.applyMix(project);
    expect(sync).toHaveBeenLastCalledWith(track.inserts, 60 / project.tempo);

    // Delays keep time with the song.
    playbackEngine.loadProject({ ...project, tempo: 60 });
    expect(sync).toHaveBeenLastCalledWith(track.inserts, 1);
  });

  it("publishes insert warnings independently per track", () => {
    resetTrackInsertWarningStoreForTests();
    playbackToneState.eqConstructorReject = true;

    const project = cloneProject(DEMO_PROJECT);
    for (const track of project.tracks) {
      track.inserts = [createTrackInsert("eq")];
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
    project.tracks[0]!.inserts = [createTrackInsert("eq")];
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
    project.tracks[0]!.inserts = [createTrackInsert("eq")];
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
    expect(playbackEngine.getHeardPosition()).toEqual({
      beat: 5,
      unwrappedBeat: 5,
      heardAtMs: 2000,
    });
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
    const loadSource = vi
      .spyOn(PlaybackResourceCache.prototype, "loadSource")
      .mockReturnValue(blockedLoad);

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

    const playing = playbackEngine.play(project, 0);
    await vi.waitFor(() => expect(loadSource).toHaveBeenCalled());
    playbackEngine.stop();
    releaseLoad?.();
    await playing;

    expect(playbackEngine.isPlaying()).toBe(false);
  });

  it("loads the audio at the playhead before Play is pressed", async () => {
    const loadSource = vi
      .spyOn(PlaybackResourceCache.prototype, "loadSource")
      .mockResolvedValue(null);
    const loaded = () => new Set(loadSource.mock.calls.map(([clip]) => clip.id));
    const track = createEmptyAudioTrack("Stems");
    const project = cloneProject(DEMO_PROJECT);
    project.lengthBars = 32;
    project.tracks = [
      {
        ...track,
        clips: [0, 100].map((startBeat) => ({
          id: `clip-at-${startBeat}`,
          trackId: track.id,
          name: "Stem",
          startBeat,
          durationBeats: 4,
          assetPath: `assets/${startBeat}.wav`,
          locked: false,
          ...DEFAULT_AUDIO_CLIP_FIELDS,
        })),
      },
    ];

    playbackEngine.loadProject(project);
    expect(loaded()).toEqual(new Set(["clip-at-0"]));

    loadSource.mockClear();
    playbackEngine.seek(100);
    expect(loaded()).toEqual(new Set(["clip-at-100"]));
  });

  it("does not play on past the end when it starts there, as after a seek", async () => {
    const project = cloneProject(DEMO_PROJECT);
    const endBeat = barsToBeats(project.lengthBars, project.timeSignature);

    await playbackEngine.play(project, endBeat);

    expect(playbackEngine.isPlaying()).toBe(false);
    expect(transport.start).not.toHaveBeenCalled();
    expect(playbackEngine.getCurrentBeat()).toBe(endBeat);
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

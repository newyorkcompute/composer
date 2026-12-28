import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

const tone = vi.hoisted(() => {
  const scheduledEvents: Array<{ id: number; time: number; callback: (time: number) => void }> =
    [];
  let nextId = 1;
  const tone = {
    scheduledEvents,
    /** Where the sound is. It moves on while the window is busy. */
    heardSeconds: 0,
    noteOff: vi.fn(),
    noteOn: vi.fn(),
    transport: {
      bpm: { value: 120 },
      seconds: 0,
      getSecondsAtTime: () => tone.transport.seconds,
      position: 0,
      stop: vi.fn(),
      cancel: vi.fn(),
      start: vi.fn(),
      clear: vi.fn(),
      scheduleOnce: vi.fn((callback: (time: number) => void, time: number) => {
        scheduledEvents.push({ id: nextId, time, callback });
        return nextId++;
      }),
    },
  };
  return tone;
});

vi.mock("./note-player", () => ({
  loadInstruments: async () => undefined,
  NotePlayer: class {
    noteOn = tone.noteOn;
    noteOff = tone.noteOff;
    stop() {}
  },
}));

/** Speakers without any delay, so that what is heard is what the transport plays. */
const NOW_MS = 1000;
vi.mock("./live-audio-context", () => ({
  liveAudioContext: () => ({
    getOutputTimestamp: () => ({ contextTime: 0, performanceTime: NOW_MS }),
  }),
}));

vi.mock("tone", () => {
  const param = () => ({
    value: 0,
    cancelScheduledValues: vi.fn(),
    cancelAndHoldAtTime: vi.fn(),
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    linearRampTo: vi.fn(),
  });
  class MockNode {
    gain = param();
    pan = param();
    volume = param();
    delayTime = param();
    connect() {
      return this;
    }
    toDestination() {
      return this;
    }
    disconnect() {}
    dispose() {}
  }
  class MockSignal extends MockNode {
    cancelScheduledValues = vi.fn();
    cancelAndHoldAtTime = vi.fn();
    setValueAtTime = vi.fn();
    linearRampToValueAtTime = vi.fn();
  }
  return {
    Volume: MockNode,
    Panner: MockNode,
    Signal: MockSignal,
    WaveShaper: MockNode,
    Gain: MockNode,
    Delay: MockNode,
    Analyser: MockNode,
    getTransport: () => tone.transport,
    gainToDb: (gain: number) => gain,
    now: () => 0,
    immediate: () => tone.heardSeconds,
    getContext: () => ({ sampleRate: 48_000 }),
    start: vi.fn().mockResolvedValue(undefined),
  };
});

import {
  cloneProject,
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  type Track,
} from "@composer/song";
import { CUT_FADE_SECONDS } from "@composer/desktop/shared/audio-clip-playback-timing";
import { DEMO_PROJECT } from "@composer/song/demo";
import { playbackEngine } from "./playback-engine";
import { PlaybackResourceCache } from "./playback-resources";

describe("playbackEngine live edits", () => {
  const SECONDS_PER_BEAT = 0.5;
  const JOIN_LEAD_SECONDS = 0.02;
  const sources = new Map<string, { start: ReturnType<typeof vi.fn> }>();
  let loadSource: MockInstance<PlaybackResourceCache["loadSource"]>;
  let fadeOutClip: MockInstance<PlaybackResourceCache["fadeOutClip"]>;

  function audioProject(
    tracks: Array<
      Array<{
        id: string;
        startBeat: number;
        durationBeats: number;
        loopLengthBeats?: number;
        sourceOffsetBeats?: number;
      }>
    >,
    lengthBars = 8,
  ) {
    const project = cloneProject(DEMO_PROJECT);
    project.tempo = 120;
    project.lengthBars = lengthBars;
    project.tracks = tracks.map((clips, index) => ({
      ...createEmptyAudioTrack(`Audio ${index}`),
      id: `trk-${index}`,
      clips: clips.map((clip) => ({
        ...DEFAULT_AUDIO_CLIP_FIELDS,
        ...clip,
        trackId: `trk-${index}`,
        name: clip.id,
        assetPath: `assets/${clip.id}.wav`,
        locked: false,
      })),
    }));
    return project;
  }

  /** Transport events not yet cleared, by the time they fire. */
  function pendingTimes(): number[] {
    const cleared = new Set(tone.transport.clear.mock.calls.map(([id]) => id));
    return tone.scheduledEvents
      .filter((event) => !cleared.has(event.id))
      .map((event) => event.time);
  }

  async function settle(): Promise<void> {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  }

  beforeEach(() => {
    playbackEngine.dispose();
    playbackEngine.setCycleConfig(false, null);
    sources.clear();
    loadSource = vi
      .spyOn(PlaybackResourceCache.prototype, "loadSource")
      .mockImplementation(async (clip) => {
        const source = sources.get(clip.id) ?? {
          context: { sampleRate: 48_000 }, buffer: { duration: 600 },
          start: vi.fn(),
        };
        sources.set(clip.id, source);
        return source as never;
      });
    vi.spyOn(PlaybackResourceCache.prototype, "getLoadedSource").mockImplementation(
      (clipId) => (sources.get(clipId) ?? null) as never,
    );
    fadeOutClip = vi.spyOn(PlaybackResourceCache.prototype, "fadeOutClip");
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    vi.spyOn(performance, "now").mockReturnValue(NOW_MS);
    tone.transport.seconds = 0;
  });

  afterEach(() => {
    playbackEngine.stop();
    tone.transport.seconds = 0;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function playThenReachBeat(project: ReturnType<typeof audioProject>, beat: number) {
    await playbackEngine.play(project, 0);
    tone.transport.seconds = beat * SECONDS_PER_BEAT;
    tone.transport.start.mockClear();
    tone.transport.stop.mockClear();
    tone.transport.clear.mockClear();
    tone.scheduledEvents.length = 0;
  }

  function expectTransportUntouched(): void {
    expect(tone.transport.stop).not.toHaveBeenCalled();
    expect(tone.transport.start).not.toHaveBeenCalled();
    expect(playbackEngine.isPlaying()).toBe(true);
  }

  it("holds no audio on standby until it is played, and lets go of it again after", async () => {
    const releaseAudio = vi.spyOn(PlaybackResourceCache.prototype, "releaseAudio");
    const project = audioProject([[{ id: "clip", startBeat: 0, durationBeats: 2 }]]);
    playbackEngine.setStandby(true);
    playbackEngine.loadProject(project);
    playbackEngine.seek(0);
    expect(loadSource).not.toHaveBeenCalled();

    await playbackEngine.play(project, 0);
    expect(loadSource).toHaveBeenCalled();
    releaseAudio.mockClear();
    playbackEngine.stop();
    expect(releaseAudio).toHaveBeenCalledOnce();

    loadSource.mockClear();
    playbackEngine.setStandby(false);
    expect(loadSource).toHaveBeenCalledOnce();
  });

  it("plays on when it is put on standby, with its takes ready to be switched to", async () => {
    const releaseAudio = vi.spyOn(PlaybackResourceCache.prototype, "releaseAudio");
    const preload = vi.spyOn(PlaybackResourceCache.prototype, "preload").mockReturnValue();
    const project = audioProject([[{ id: "clip", startBeat: 0, durationBeats: 8 }]]);
    const takes = [{ ...DEFAULT_AUDIO_CLIP_FIELDS, assetPath: "assets/take.wav" }] as never;
    await playThenReachBeat(project, 2);
    playbackEngine.setStandby(true);
    expectTransportUntouched();
    expect(releaseAudio).not.toHaveBeenCalled();

    playbackEngine.preloadTakes(takes);
    expect(preload).toHaveBeenLastCalledWith(takes, 120);
    playbackEngine.loadProject({ ...project });
    expect(preload).toHaveBeenLastCalledWith(takes, 120);

    playbackEngine.stop();
    expect(releaseAudio).toHaveBeenCalledOnce();
    playbackEngine.preloadTakes([]);
    playbackEngine.setStandby(false);
  });

  it("leaves a silenced clip out until it is brought back", async () => {
    const project = audioProject([
      [
        { id: "old-take", startBeat: 4, durationBeats: 2 },
        { id: "backing", startBeat: 2, durationBeats: 2 },
      ],
    ]);
    playbackEngine.silenceClip("old-take");
    await playbackEngine.play(project, 0);
    await settle();
    expect(pendingTimes()).toContain(1);
    expect(pendingTimes()).not.toContain(2);

    playbackEngine.silenceClip(null);
    await settle();
    expect(pendingTimes()).toContain(2);
  });

  it("reschedules only the moved clip and keeps the transport running", async () => {
    const still = { id: "still", startBeat: 0, durationBeats: 8 };
    await playThenReachBeat(
      audioProject([[still], [{ id: "moved", startBeat: 4, durationBeats: 2 }]]),
      2,
    );

    playbackEngine.loadProject(
      audioProject([[still], [{ id: "moved", startBeat: 6, durationBeats: 2 }]]),
    );
    await settle();

    expectTransportUntouched();
    expect(fadeOutClip.mock.calls.map(([clipId]) => clipId)).toEqual(["moved"]);
    expect(pendingTimes()).toEqual([6 * SECONDS_PER_BEAT]);
  });

  it("does not play a round that the window missed after its clip is deleted", async () => {
    const loop = { id: "loop", startBeat: 0, durationBeats: 2, loopLengthBeats: 0.25 };
    tone.scheduledEvents.length = 0;
    tone.transport.clear.mockClear();
    await playbackEngine.play(audioProject([[loop]]), 0);
    tone.transport.seconds = SECONDS_PER_BEAT;
    const missed = tone.scheduledEvents.filter(({ time }) => time < SECONDS_PER_BEAT);

    playbackEngine.loadProject(audioProject([[]]));
    await settle();

    const cleared = new Set(tone.transport.clear.mock.calls.map(([id]) => id));
    for (const { id, time, callback } of missed) if (!cleared.has(id)) callback(time);
    expect(sources.get("loop")!.start).not.toHaveBeenCalled();
  });

  it("fades a playing clip out when another is moved over its end", async () => {
    const playing = { id: "playing", startBeat: 0, durationBeats: 8 };
    await playThenReachBeat(
      audioProject([[playing, { id: "next", startBeat: 8, durationBeats: 8 }]]),
      2,
    );

    playbackEngine.loadProject(
      audioProject([[playing, { id: "next", startBeat: 6, durationBeats: 8 }]]),
    );
    await settle();

    expectTransportUntouched();
    expect(fadeOutClip.mock.calls.map(([clipId]) => clipId)).toEqual(["playing", "next"]);
    expect(pendingTimes()[0]).toBeCloseTo(2 * SECONDS_PER_BEAT + JOIN_LEAD_SECONDS, 6);
    expect(pendingTimes()[1]).toBe(6 * SECONDS_PER_BEAT);
  });

  it("joins a clip added under the playhead at the matching source position", async () => {
    await playThenReachBeat(audioProject([[]]), 2);

    playbackEngine.loadProject(
      audioProject([[{ id: "new", startBeat: 0, durationBeats: 8 }]]),
    );
    await settle();

    expectTransportUntouched();
    const joinSeconds = 2 * SECONDS_PER_BEAT + JOIN_LEAD_SECONDS;
    const [event] = tone.scheduledEvents;
    expect(event!.time).toBeCloseTo(joinSeconds, 6);
    event!.callback(10);
    const [time, offset] = sources.get("new")!.start.mock.calls[0]!;
    expect(time).toBeCloseTo(10 - CUT_FADE_SECONDS, 6);
    expect(offset).toBeCloseTo(joinSeconds - CUT_FADE_SECONDS, 6);
  });

  it("restarts at a new tempo without waiting for a slow clip, then joins it", async () => {
    const project = audioProject([
      [{ id: "ready", startBeat: 0, durationBeats: 32 }],
      [{ id: "slow", startBeat: 0, durationBeats: 32 }],
    ]);
    await playThenReachBeat(project, 2);

    const loadNow = loadSource.getMockImplementation()!;
    let finishLoad: () => void = () => {};
    const loaded = new Promise<void>((resolve) => {
      finishLoad = resolve;
    });
    sources.delete("slow");
    loadSource.mockImplementation(async (clip, tempoBpm, session) => {
      if (clip.id === "slow") await loaded;
      return loadNow(clip, tempoBpm, session);
    });

    playbackEngine.loadProject({ ...project, tempo: 100 });
    tone.transport.seconds = 0;
    await vi.waitFor(() => expect(tone.transport.start).toHaveBeenCalled());
    for (const event of tone.scheduledEvents.filter(({ time }) => time === 0)) {
      event.callback(0);
    }
    expect(sources.get("ready")!.start).toHaveBeenCalledTimes(1);
    expect(sources.has("slow")).toBe(false);

    tone.scheduledEvents.length = 0;
    finishLoad();
    await settle();
    tone.scheduledEvents[0]!.callback(JOIN_LEAD_SECONDS);
    expect(sources.get("slow")!.start).toHaveBeenCalledTimes(1);
    expect(sources.get("ready")!.start).toHaveBeenCalledTimes(1);
  });

  type NoteSpec = { pitch: number; startBeat: number; durationBeats: number; velocity?: number };

  /** One audio clip, plus a lead track holding one MIDI clip per list of notes. */
  function midiProject(clips: NoteSpec[][], instrument = "square-lead") {
    const project = audioProject([[{ id: "audio", startBeat: 0, durationBeats: 8 }]]);
    const lead = cloneProject(DEMO_PROJECT).tracks.find((track) => track.id === "trk-lead")!;
    const midiTrack = {
      ...lead,
      instrumentId: instrument,
      clips: clips.map((notes, index) => ({
        ...lead.clips[0]!,
        id: `midi-${index}`,
        startBeat: 0,
        durationBeats: 8,
        loopLengthBeats: undefined,
        loopOffsetBeats: undefined,
        notes: notes.map((note, n) => ({ velocity: 100, ...note, id: `n-${index}-${n}` })),
      })),
    } as Track;
    return { ...project, tracks: [...project.tracks, midiTrack] };
  }

  /** Fire every event due by `beat`, as the transport would. */
  function fireUntil(beat: number): void {
    for (const event of tone.scheduledEvents) {
      if (event.time <= beat * SECONDS_PER_BEAT) event.callback(event.time);
    }
  }

  it("moves an edited MIDI note without touching other tracks", async () => {
    await playThenReachBeat(midiProject([[{ pitch: 60, startBeat: 4, durationBeats: 1 }]]), 2);

    playbackEngine.loadProject(midiProject([[{ pitch: 60, startBeat: 5, durationBeats: 1 }]]));
    await settle();

    expectTransportUntouched();
    // The note's start and its release.
    expect(tone.transport.clear).toHaveBeenCalledTimes(2);
    expect(fadeOutClip).not.toHaveBeenCalled();
    expect(pendingTimes()).toEqual([5 * SECONDS_PER_BEAT, 6 * SECONDS_PER_BEAT]);
  });

  it("releases only the held note that was deleted", async () => {
    const pad = { pitch: 48, startBeat: 0, durationBeats: 8 };
    const kept = { pitch: 55, startBeat: 0, durationBeats: 8 };
    await playbackEngine.play(midiProject([[pad, kept], [{ ...kept, pitch: 72 }]]), 0);
    fireUntil(2);
    tone.transport.seconds = 2 * SECONDS_PER_BEAT;
    tone.noteOff.mockClear();

    playbackEngine.loadProject(midiProject([[kept], [{ ...kept, pitch: 72 }]]));
    await settle();
    expect(tone.noteOff.mock.calls.map(([pitch]) => pitch)).toEqual([48]);

    // The kept note was handed to the edited clip, so deleting it later still releases it.
    playbackEngine.loadProject(midiProject([[], [{ ...kept, pitch: 72 }]]));
    await settle();
    expect(tone.noteOff.mock.calls.map(([pitch]) => pitch)).toEqual([48, 55]);
  });

  it("does not drop an unchanged note that is about to start", async () => {
    const imminent = { pitch: 60, startBeat: 2.02, durationBeats: 0.25 };
    const later = { pitch: 62, startBeat: 4, durationBeats: 1 };
    await playbackEngine.play(midiProject([[imminent, later]]), 0);
    const imminentEvent = tone.scheduledEvents.find(
      (event) => Math.abs(event.time - 2.02 * SECONDS_PER_BEAT) < 1e-9,
    );
    tone.transport.seconds = 2 * SECONDS_PER_BEAT;
    tone.transport.clear.mockClear();

    playbackEngine.loadProject(midiProject([[imminent, { ...later, velocity: 50 }]]));
    await settle();

    expect(imminentEvent).toBeDefined();
    expect(tone.transport.clear).not.toHaveBeenCalledWith(imminentEvent!.id);
  });

  it("picks a held note back up when its clip moves under the playhead", async () => {
    await playbackEngine.play(midiProject([[{ pitch: 48, startBeat: 0, durationBeats: 8 }]]), 0);
    fireUntil(2);
    tone.transport.seconds = 2 * SECONDS_PER_BEAT;
    tone.scheduledEvents.length = 0;
    tone.noteOff.mockClear();
    tone.noteOn.mockClear();

    playbackEngine.loadProject(midiProject([[{ pitch: 48, startBeat: 1, durationBeats: 8 }]]));
    await settle();

    expect(tone.noteOff.mock.calls.map(([pitch]) => pitch)).toEqual([48]);
    const [start, end] = tone.scheduledEvents;
    expect(start!.time).toBeCloseTo(2 * SECONDS_PER_BEAT + JOIN_LEAD_SECONDS, 6);
    start!.callback(10);
    expect(tone.noteOn.mock.calls.map(([pitch]) => pitch)).toEqual([48]);
    // The note's first release is withdrawn, so it cannot cut the resumed note short.
    expect(pendingTimes()).toHaveLength(2);
    expect(end!.time).toBeCloseTo(9 * SECONDS_PER_BEAT, 6);
  });

  it("does not re-hit a drum note that started before the playhead", async () => {
    const drums = (startBeat: number) =>
      midiProject([[{ pitch: 36, startBeat, durationBeats: 4 }]], "drum-kit");
    await playThenReachBeat(drums(0), 2);

    playbackEngine.loadProject(drums(1));
    await settle();

    expect(pendingTimes()).toEqual([]);
  });

  it("schedules automation up to the new end when the project gets longer", async () => {
    const clips = [[{ id: "a", startBeat: 0, durationBeats: 8 }]];
    await playThenReachBeat(audioProject(clips, 8), 2);
    const schedule = vi.spyOn(
      playbackEngine as unknown as {
        scheduleTrackAutomationForWindow: (project: unknown, from: number, until: number) => void;
      },
      "scheduleTrackAutomationForWindow",
    );

    playbackEngine.loadProject(audioProject(clips, 16));

    expect(schedule).toHaveBeenCalledTimes(1);
    expect(schedule.mock.calls[0]!.slice(1, 3)).toEqual([2, 64]);
  });

  it("drops the old instrument's notes at once when the instrument changes", async () => {
    const notes = [[{ pitch: 60, startBeat: 4, durationBeats: 1 }]];
    await playThenReachBeat(midiProject(notes), 2);
    sources.clear();
    loadSource.mockReturnValue(new Promise(() => {}));

    playbackEngine.loadProject(midiProject(notes, "sub-bass"));

    expect(tone.transport.clear).toHaveBeenCalledTimes(2);
  });

  it("leaves a later clip alone when it loaded after playback began", async () => {
    const late = { id: "late", startBeat: 20, durationBeats: 8 };
    const loadLate = loadSource.getMockImplementation()!;
    await playbackEngine.play(audioProject([[late], []]), 0);
    sources.delete("late");
    playbackEngine.stop();
    loadSource.mockImplementation(async () => null);
    await playThenReachBeat(audioProject([[late], []]), 2);
    loadSource.mockImplementation(loadLate);
    loadSource.mockClear();

    playbackEngine.loadProject(
      audioProject([[late], [{ id: "other", startBeat: 4, durationBeats: 1 }]]),
    );
    await settle();

    expect(loadSource.mock.calls.map(([clip]) => clip.id)).toEqual(["other"]);
    expect(fadeOutClip).not.toHaveBeenCalled();
  });

  it("plays edits made while the audio context starts", async () => {
    const { start } = await import("tone");
    let resumeAudio: () => void = () => {};
    vi.mocked(start).mockReturnValueOnce(
      new Promise<void>((resolve) => {
        resumeAudio = resolve;
      }),
    );
    tone.scheduledEvents.length = 0;
    tone.transport.clear.mockClear();

    const playing = playbackEngine.play(
      audioProject([[{ id: "a", startBeat: 4, durationBeats: 2 }]]),
      0,
    );
    playbackEngine.loadProject(audioProject([[{ id: "a", startBeat: 6, durationBeats: 2 }]]));
    resumeAudio();
    await playing;

    expect(pendingTimes()).toContain(6 * SECONDS_PER_BEAT);
    expect(pendingTimes()).not.toContain(4 * SECONDS_PER_BEAT);
  });

  it("stops if the project is shortened past the playhead while loading", async () => {
    let finishLoad: () => void = () => {};
    loadSource.mockReturnValue(
      new Promise((resolve) => {
        finishLoad = () => resolve(null);
      }),
    );
    const clip = { id: "a", startBeat: 24, durationBeats: 4 };
    const playing = playbackEngine.play(audioProject([[clip]]), 24);
    await settle();
    playbackEngine.loadProject(audioProject([[clip]], 2));
    finishLoad();
    await playing;

    expect(playbackEngine.isPlaying()).toBe(false);
  });

  it("does not touch audio for a rename", async () => {
    const project = audioProject([[{ id: "a", startBeat: 0, durationBeats: 8 }]]);
    await playThenReachBeat(project, 2);

    const renamed = cloneProject(project);
    renamed.tracks[0]!.name = "Renamed";
    (renamed.tracks[0]!.clips[0] as { name: string }).name = "Renamed clip";
    playbackEngine.loadProject(renamed);
    await settle();

    expectTransportUntouched();
    expect(fadeOutClip).not.toHaveBeenCalled();
    expect(tone.scheduledEvents).toEqual([]);
  });

  it("keeps playing when a track is added, removed, muted and restored", async () => {
    const a = { id: "a", startBeat: 0, durationBeats: 8 };
    const b = { id: "b", startBeat: 0, durationBeats: 8 };
    await playThenReachBeat(audioProject([[a]]), 2);

    const both = audioProject([[a], [b]]);
    playbackEngine.loadProject(both);
    await settle();
    playbackEngine.loadProject(audioProject([[a]]));
    await settle();
    playbackEngine.loadProject(both);
    await settle();
    const muted = cloneProject(both);
    muted.tracks[1]!.mute = true;
    playbackEngine.applyMix(muted);
    await settle();

    expectTransportUntouched();
    expect(fadeOutClip.mock.calls.map(([clipId]) => clipId)).toEqual(["b", "b"]);
    expect(pendingTimes()).toEqual([]);
  });

  it("applies only the latest of several edits made while audio loads", async () => {
    await playThenReachBeat(audioProject([[]]), 2);
    const loads: Array<() => void> = [];
    loadSource.mockImplementation(
      (clip: { id: string }) =>
        new Promise((resolve) => {
          loads.push(() => {
            sources.set(clip.id, { start: vi.fn() });
            resolve(sources.get(clip.id) as never);
          });
        }),
    );

    playbackEngine.loadProject(audioProject([[{ id: "a", startBeat: 4, durationBeats: 2 }]]));
    playbackEngine.loadProject(audioProject([[{ id: "a", startBeat: 6, durationBeats: 2 }]]));
    for (const finish of loads) finish();
    await settle();

    expect(pendingTimes()).toEqual([6 * SECONDS_PER_BEAT]);
  });

  it("moves the project-end stop when the project gets longer", async () => {
    await playThenReachBeat(audioProject([[]], 1), 2);

    playbackEngine.loadProject(audioProject([[]], 2));
    await settle();

    expectTransportUntouched();
    expect(pendingTimes()).toContain(8 * SECONDS_PER_BEAT);
    expect(tone.transport.clear).toHaveBeenCalled();
  });

  it("stops when a different project is opened", async () => {
    await playThenReachBeat(audioProject([[]]), 2);

    playbackEngine.loadProject({ ...audioProject([[]]), id: "another-project" });

    expect(playbackEngine.isPlaying()).toBe(false);
  });

  describe("in a cycle", () => {
    const CYCLE = { startBeat: 0, endBeat: 4 };

    /** Run scheduled events in order, moving the transport with them. */
    async function advanceTo(beat: number): Promise<void> {
      const fired = new Set<number>();
      for (;;) {
        const cleared = new Set(tone.transport.clear.mock.calls.map(([id]) => id));
        const [event] = tone.scheduledEvents
          .filter(
            ({ id, time }) =>
              !fired.has(id) && !cleared.has(id) && time >= tone.transport.seconds,
          )
          .sort((a, b) => a.time - b.time);
        if (!event || event.time > beat * SECONDS_PER_BEAT) break;
        fired.add(event.id);
        tone.transport.seconds = event.time;
        event.callback(event.time);
        await settle();
      }
      tone.transport.seconds = beat * SECONDS_PER_BEAT;
    }

    async function playFromStart(project: ReturnType<typeof audioProject>) {
      tone.scheduledEvents.length = 0;
      tone.transport.clear.mockClear();
      await playbackEngine.play(project, 0);
      tone.transport.stop.mockClear();
      tone.transport.start.mockClear();
    }

    const startBeats = (clipId: string) =>
      sources.get(clipId)!.start.mock.calls.map(([time]) => time / SECONDS_PER_BEAT);

    it("repeats on exact multiples of the cycle without touching the transport", async () => {
      playbackEngine.setCycleConfig(true, CYCLE);
      await playFromStart(audioProject([[{ id: "a", startBeat: 0, durationBeats: 8 }]]));

      await advanceTo(199);

      expectTransportUntouched();
      const starts = sources.get("a")!.start.mock.calls;
      expect(starts).toHaveLength(50);
      starts.forEach(([time, offset, duration], pass) => {
        expect(time).toBeCloseTo(pass * 4 * SECONDS_PER_BEAT, 9);
        expect(offset).toBe(0);
        expect(duration).toBeCloseTo(4 * SECONDS_PER_BEAT, 9);
      });
      expect(playbackEngine.getCurrentBeat()).toBeCloseTo(3, 9);
      // Events that have played are dropped rather than piling up.
      expect(pendingTimes().length).toBeLessThan(12);
    });

    it("leaves out the rounds of a short loop that ended while the window was busy", async () => {
      await playFromStart(
        audioProject([[{ id: "a", startBeat: 0, durationBeats: 8, loopLengthBeats: 1 }]]),
      );
      await advanceTo(1.5);
      tone.heardSeconds = 4.5 * SECONDS_PER_BEAT;
      await advanceTo(6);
      tone.heardSeconds = 0;

      expect(startBeats("a")).toEqual([0, 1, 4, 5, 6]);
    });

    it("leaves out a round when the next one is already fading in", async () => {
      await playFromStart(
        audioProject([
          [{ id: "a", startBeat: 0, durationBeats: 8, loopLengthBeats: 1, sourceOffsetBeats: 1 }],
        ]),
      );
      await advanceTo(1.5);
      sources.get("a")!.start.mockClear();
      // Beat 3 has not ended, but the fade into beat 4 has begun.
      tone.heardSeconds = 4 * SECONDS_PER_BEAT - CUT_FADE_SECONDS / 2;
      await advanceTo(4);
      tone.heardSeconds = 0;

      const starts = sources.get("a")!.start.mock.calls.map(([time]) => time);
      expect(starts).toEqual([expect.closeTo(4 * SECONDS_PER_BEAT - CUT_FADE_SECONDS, 4)]);
    });

    it("applies an edit to passes that were already scheduled", async () => {
      playbackEngine.setCycleConfig(true, CYCLE);
      await playFromStart(audioProject([[{ id: "a", startBeat: 3, durationBeats: 1 }]]));
      await advanceTo(2);

      playbackEngine.loadProject(
        audioProject([[{ id: "a", startBeat: 1, durationBeats: 1 }]]),
      );
      await settle();
      await advanceTo(10);

      expect(startBeats("a")).toEqual([5, 9]);
    });

    it("keeps a clip sounding when the new cycle does not cut it", async () => {
      await playFromStart(
        audioProject([
          [{ id: "short", startBeat: 0, durationBeats: 3 }],
          [{ id: "long", startBeat: 0, durationBeats: 16 }],
        ]),
      );
      await advanceTo(2);

      playbackEngine.setCycleConfig(true, CYCLE);
      await settle();

      expectTransportUntouched();
      expect(fadeOutClip.mock.calls.map(([clipId]) => clipId)).toEqual(["long"]);
      expect(playbackEngine.getCurrentBeat()).toBeCloseTo(2, 9);
      await advanceTo(5);
      expect(playbackEngine.getCurrentBeat()).toBeCloseTo(1, 9);
      expect(startBeats("short")).toEqual([0, 4]);
    });

    it("jumps to the cycle start when the playhead is outside a new cycle", async () => {
      await playFromStart(audioProject([[{ id: "a", startBeat: 0, durationBeats: 32 }]]));
      await advanceTo(2);

      playbackEngine.setCycleConfig(true, { startBeat: 8, endBeat: 12 });
      await settle();

      expectTransportUntouched();
      expect(playbackEngine.getCurrentBeat()).toBeCloseTo(8, 9);
    });

    it("plays the downbeat in full after jumping into a new cycle", async () => {
      await playFromStart(audioProject([[{ id: "a", startBeat: 8, durationBeats: 4 }]]));
      await advanceTo(2);

      playbackEngine.setCycleConfig(true, { startBeat: 8, endBeat: 12 });
      await settle();
      await advanceTo(3);

      const [time, offset, duration] = sources.get("a")!.start.mock.calls[0]!;
      expect(time).toBeCloseTo(2 * SECONDS_PER_BEAT + JOIN_LEAD_SECONDS, 9);
      expect(offset).toBe(0);
      expect(duration).toBeCloseTo(4 * SECONDS_PER_BEAT, 9);
    });

    it("keeps everything else playing while a slow file loads, then joins it", async () => {
      playbackEngine.setCycleConfig(true, CYCLE);
      const loop = { id: "loop", startBeat: 0, durationBeats: 4 };
      await playFromStart(audioProject([[loop]]));
      await advanceTo(1);

      const loadNow = loadSource.getMockImplementation()!;
      let finishLoad: () => void = () => {};
      const loaded = new Promise<void>((resolve) => {
        finishLoad = resolve;
      });
      loadSource.mockImplementation(async (clip, tempoBpm, session) => {
        if (clip.id === "slow") await loaded;
        return loadNow(clip, tempoBpm, session);
      });
      playbackEngine.loadProject(
        audioProject([[loop], [{ id: "slow", startBeat: 0, durationBeats: 4 }]]),
      );
      await advanceTo(21);
      expect(startBeats("loop")).toEqual([0, 4, 8, 12, 16, 20]);
      expect(sources.has("slow")).toBe(false);

      finishLoad();
      await settle();
      await advanceTo(25);
      expect(startBeats("slow")[0]).toBeCloseTo(
        21 + (JOIN_LEAD_SECONDS - CUT_FADE_SECONDS) / SECONDS_PER_BEAT,
        6,
      );
      expect(startBeats("slow").at(-1)).toBeCloseTo(24, 9);
    });

    it("starts in step with a cycle that was set while playback was loading", async () => {
      const { start } = await import("tone");
      let resumeAudio: () => void = () => {};
      vi.mocked(start).mockReturnValueOnce(
        new Promise<void>((resolve) => {
          resumeAudio = resolve;
        }),
      );
      const playing = playbackEngine.play(
        audioProject([[{ id: "a", startBeat: 0, durationBeats: 32 }]]),
        20,
      );
      playbackEngine.setCycleConfig(true, { startBeat: 0, endBeat: 8 });
      resumeAudio();
      await playing;

      expect(playbackEngine.getCurrentBeat()).toBe(0);
    });

    it("plays on to the project end when the cycle is switched off", async () => {
      playbackEngine.setCycleConfig(true, CYCLE);
      await playFromStart(
        audioProject([[{ id: "a", startBeat: 0, durationBeats: 32 }]], 2),
      );
      await advanceTo(6);

      playbackEngine.setCycleConfig(false, null);
      await settle();
      await advanceTo(11.9);
      expect(playbackEngine.isPlaying()).toBe(true);
      expect(playbackEngine.getCurrentBeat()).toBeCloseTo(7.9, 6);
      await advanceTo(12.1);
      expect(playbackEngine.isPlaying()).toBe(false);
    });
  });
});

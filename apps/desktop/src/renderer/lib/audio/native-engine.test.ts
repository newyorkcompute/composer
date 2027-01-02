import type { EngineDevice, EngineScore, EngineStatus, PluginReport } from "@composer/engine";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Commands stay readable here: each message is the call that made it. */
type Sent = { type: string; [key: string]: unknown };
const loadClipAudio = vi.hoisted(() => vi.fn());
const loadPiano = vi.hoisted(() => vi.fn());

vi.mock("@composer/engine", () => ({
  EngineCommands: class {
    configure = () => ({ type: "configure" });
    setOutput = (label: string | null) => ({ type: "setOutput", label });
    setInput = (label: string | null) => ({ type: "setInput", label });
    addAudio = (id: number) => [{ type: "addAudio", id }];
    removeAudio = (id: number) => ({ type: "removeAudio", id });
    addPlugin = (id: number, { path }: { path: string }, state?: Uint8Array) => ({
      type: "addPlugin",
      id,
      path,
      state: state && new TextDecoder().decode(state),
    });
    addSynth = (id: number, patch: unknown) => ({ type: "addSynth", id, patch });
    addSampler = (id: number) => ({ type: "addSampler", id });
    addSample = (id: number, sample: object) => ({ type: "addSample", id, ...sample });
    removeInstrument = (id: number) => ({ type: "removeInstrument", id });
    noteOn = (id: number, pitch: number, velocity: number) => ({ type: "noteOn", id, pitch, velocity });
    noteOff = (id: number, pitch: number) => ({ type: "noteOff", id, pitch });
    readSpectrum = (deviceId: number) => ({ type: "readSpectrum", deviceId });
    openPlugin = (id: number, title: string) => ({ type: "openPlugin", id, title });
    setScore = (score: unknown) => ({ type: "setScore", score });
    play = (play: object) => ({ type: "play", ...play });
    stop = () => ({ type: "stop" });
  },
}));
vi.mock("tone", () => ({ start: vi.fn(), getContext: () => ({ sampleRate: 48_000 }) }));
vi.mock("./metronome-click", () => ({ renderMetronomeClick: async () => new Float32Array(1) }));
vi.mock("./playback-resources", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadClipAudio,
}));

vi.mock("./piano-samples", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadPiano,
  pianoLayers: () =>
    Array.from({ length: 4 }, () => ({ getChannelData: () => new Float32Array(140 * 48_000) })),
}));

import { NativeEngine } from "./native-engine";
import { addClipTake, playTakeBetween, type MidiClip } from "@composer/song";
import type { InstrumentId } from "@composer/song/instruments";
import { MASTER_CHANNEL_ID } from "@composer/song/mix-channels";
import { createSharedEffect } from "@composer/song/shared-effects";
import { createPluginInsert, createTrackInsert } from "@composer/song/track-inserts";
import { audioClip, audioSong, pluginSong } from "./native-test-song";
import { plugins } from "./plugins";

const SERUM = { name: "Serum", path: "/Serum.vst3", kind: "instrument" } as const;
const KICKSTART = { name: "Kickstart", path: "/Kickstart.vst3", kind: "effect" } as const;
import { SYNTH_PATCHES } from "./synth-patches";

const audio = { numberOfChannels: 1, getChannelData: () => new Float32Array(1) };

describe("NativeEngine", () => {
  let sent: Sent[];
  let engine: NativeEngine;
  let report: (status: EngineStatus) => void;
  let reportPlugin: (report: PluginReport) => void;
  let crash: () => void;
  const onPluginReport = vi.fn();
  const onFailure = vi.fn();
  const onInputLost = vi.fn();
  const last = (type: string) => sent.findLast((message) => message.type === type);
  const lastScore = () => last("setScore")!.score as EngineScore;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    loadClipAudio.mockResolvedValue(audio);
    sent = [];
    plugins.setAvailable([SERUM, KICKSTART]);
    engine = new NativeEngine(
      {
        getSetting: vi.fn(),
        setEnabled: vi.fn(),
        start: vi.fn(async () => {}),
        send: vi.fn(async (message) => void sent.push(message as unknown as Sent)),
        onStatus: (listener) => {
          report = listener;
          return () => {};
        },
        listPlugins: vi.fn(),
        listSerumPresets: vi.fn(),
        readSerumPreset: vi.fn(),
        startOffline: vi.fn(),
        sendOffline: vi.fn(),
        stopOffline: vi.fn(),
        onPlugin: (listener) => {
          reportPlugin = listener;
          return () => {};
        },
        onExit: (listener) => {
          crash = listener;
          return () => {};
        },
      },
      { onFailure, onPluginReport, onInputLost },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  function status(changes: Partial<EngineStatus["position"]> = {}, peaks?: [number, number][]) {
    const { revision } = lastScore();
    report({
      position: {
        play: last("play")!.id as number,
        revision,
        isPlaying: true,
        startFrame: ((last("play")!.fromSeconds as number) * 48_000),
        startsAtMs: Date.now() - 500,
        ...changes,
      },
      isResting: false,
      levels: peaks && { revision, peaks },
    });
  }

  /** Playing, with the first beat heard half a second ago. */
  async function start(song = audioSong(), fromBeat = 0, countInBeats = 0) {
    const started = engine.play(song, fromBeat, countInBeats);
    await vi.waitFor(() => expect(last("play")).toBeDefined());
    status();
    await started;
  }

  it("asks for the spectrum of an EQ while it plays, and knows the newest", async () => {
    const eq = createTrackInsert("eq");
    const song = audioSong();
    const tracks = song.tracks.map((track) => ({ ...track, inserts: [eq] }));
    const spectrum = () => engine.getInsertSpectrum(tracks[0]!.id, eq.id);
    expect(spectrum()).toBeNull();
    await start({ ...song, tracks });

    expect(spectrum()).toBeNull();
    const deviceId = lastScore().tracks[0]!.devices[0]!.id;
    expect(last("readSpectrum")).toMatchObject({ deviceId });
    const answer = (levels: string) =>
      report({ position: { play: 0, revision: 0, isPlaying: false, startFrame: 0, startsAtMs: 0 }, isResting: false, spectra: [{ deviceId, levels }] });
    answer(btoa("\x00\x15"));
    expect(spectrum()).toEqual({ db: Float32Array.of(-0, -10.5), sampleRate: 48_000 });
    answer("");
    expect(spectrum()).toBeNull();

    answer(btoa("\x15"));
    engine.stop();
    expect(spectrum()).toBeNull();
  });

  it("sends the audio, the song and the start, then follows the engine's position", async () => {
    await start(audioSong(), 2, 4);
    // The score goes out as soon as the song is known, once its audio has loaded, and at the start.
    expect(sent.map(({ type }) => type)).toEqual([
      "configure", "addAudio", "addAudio", "addAudio", "setScore", "setScore", "setScore", "play",
    ]);
    expect(lastScore().regions).toHaveLength(1);
    expect(last("play")).toMatchObject({ fromSeconds: 1, countInSeconds: 2 });
    expect((last("play")!.countInClicks as unknown[])).toHaveLength(4);
    expect(engine.isPlaying()).toBe(true);
    expect(engine.getCurrentBeat()).toBeCloseTo(3, 1);
  });

  it("loads the audio while nothing plays, so that Play starts at once", async () => {
    engine.prepare(audioSong());
    await vi.waitFor(() => expect(lastScore().regions).toHaveLength(1));
    expect(last("play")).toBeUndefined();
    loadClipAudio.mockClear();

    await start();

    expect(loadClipAudio).not.toHaveBeenCalled();
  });

  it("starts nothing for an empty song", () => {
    engine.prepare({ ...audioSong(), tracks: [] });
    expect(sent).toEqual([]);
  });

  it("waits for clips near the start, but not for later ones", async () => {
    const later = audioClip("later", { startBeat: 40 });
    let finish = () => {};
    loadClipAudio.mockImplementation(({ assetPath }) =>
      assetPath.includes("later")
        ? new Promise((resolve) => (finish = () => resolve(audio)))
        : Promise.resolve(audio),
    );
    await start(audioSong({ clips: [audioClip("clip"), later] }, { lengthBars: 16 }));
    expect(lastScore().regions).toHaveLength(1);
    finish();
    await vi.waitFor(() => expect(lastScore().regions).toHaveLength(2));
  });

  it("plays the takes of a clip that are there while another one loads", async () => {
    const takes = addClipTake(audioClip("one"), { assetPath: "assets/two.wav", gain: 1, shiftBeats: 0 });
    const clip = playTakeBetween(takes, { number: 1, startBeat: 0, endBeat: 2 });
    let finish = () => {};
    loadClipAudio.mockImplementation(({ assetPath }) =>
      assetPath.includes("two")
        ? new Promise((resolve) => (finish = () => resolve(audio)))
        : Promise.resolve(audio),
    );
    engine.prepare(audioSong({ clips: [clip] }));
    await vi.waitFor(() => expect(lastScore().regions).toHaveLength(1));
    finish();
    await vi.waitFor(() => expect(lastScore().regions).toHaveLength(2));
  });

  it("plays on without a clip whose file can't be read", async () => {
    loadClipAudio.mockRejectedValue(new Error("gone"));
    await start();
    expect(lastScore().regions).toEqual([]);
    expect(engine.isPlaying()).toBe(true);
  });

  it("leaves the engine alone when the song ends, until a key is played", async () => {
    await start(pluginSong(undefined));
    status({ isPlaying: false });
    expect(engine.isPlaying()).toBe(false);
    expect(last("stop")).toBeUndefined();

    engine.noteOn("midi", 60, 100);
    engine.noteOn("midi", 64, 100);
    expect(sent.filter(({ type }) => type === "stop")).toHaveLength(1);
  });

  it("sends every change while it plays, also before the first beat is heard", async () => {
    const started = engine.play(audioSong());
    await vi.waitFor(() => expect(last("play")).toBeDefined());
    engine.loadProject(audioSong({ volume: 0.25 }));
    await Promise.resolve();
    expect(lastScore().tracks[0]!.gain).toBe(0.25);
    status();
    await started;

    const { revision } = lastScore();
    engine.setMetronomeEnabled(true);
    engine.silenceClip("clip");
    await Promise.resolve();
    expect(lastScore().revision).toBe(revision + 1);
    expect(lastScore()).toMatchObject({ isMetronomeOn: true, regions: [] });
    engine.setCycleConfig(true, { startBeat: 4, endBeat: 8 });
    await Promise.resolve();
    expect(lastScore().cycle).toEqual({ startSeconds: 2, endSeconds: 4 });
  });

  it("drops audio that the song no longer uses", async () => {
    await start();
    const { audioId } = lastScore().regions[0]!;
    engine.loadProject(audioSong({ clips: [] }));
    await Promise.resolve();
    expect(sent.slice(-2)).toMatchObject([{ type: "setScore" }, { type: "removeAudio", id: audioId }]);
  });

  it("keeps the old sound of a silenced clip whose new audio is still loading", async () => {
    await start();
    const { audioId } = lastScore().regions[0]!;
    loadClipAudio.mockReturnValue(new Promise(() => {}));
    engine.silenceClip("clip");
    engine.loadProject(audioSong({ clips: [audioClip("clip", { assetPath: "assets/new.wav" })] }));
    await Promise.resolve();
    expect(last("removeAudio")).toBeUndefined();
    engine.silenceClip(null);
    await Promise.resolve();
    expect(lastScore().regions).toMatchObject([{ audioId }]);
  });

  it("shows the engine's levels while it plays", async () => {
    await start();
    status({}, [[0.5, 0.25]]);
    expect(engine.readTrackWaveform("track")).toEqual([Float32Array.of(0.5), Float32Array.of(0.25)]);
    expect(engine.advanceMeter("track", 16)).toBe(true);
    status({}, [[0.5, 0.25], [0.75, 1]]);
    expect(engine.readTrackWaveform(MASTER_CHANNEL_ID)).toEqual([
      Float32Array.of(0.75),
      Float32Array.of(1),
    ]);
    engine.stop();
    expect(engine.readTrackWaveform("track")).toBeNull();
  });

  it("keeps its place when stopped, and moves to the end with the song", async () => {
    await start();
    engine.stop();
    expect(last("stop")).toBeDefined();
    expect(engine.getCurrentBeat()).toBeCloseTo(1, 1);

    sent = [];
    await start();
    status({ isPlaying: false });
    expect(engine.isPlaying()).toBe(false);
    expect(engine.getCurrentBeat()).toBe(16);
  });

  it("does not start once it has been stopped", async () => {
    const started = engine.play(audioSong());
    engine.stop();
    await started;
    expect(last("play")).toBeUndefined();
    expect(engine.isActive()).toBe(false);
  });

  it("plays on from where it is sent", async () => {
    await start();
    sent = [];
    engine.seek(8);
    await vi.waitFor(() => expect(last("play")).toMatchObject({ fromSeconds: 4 }));
  });

  it("hands over its beat when the engine crashes, and starts a new one next time", async () => {
    await start();
    crash();
    expect(onFailure).toHaveBeenCalledExactlyOnceWith(expect.closeTo(1, 1));
    expect(engine.isPlaying()).toBe(false);

    sent = [];
    await start();
    expect(sent[0]).toEqual({ type: "configure" });
    expect(lastScore().regions).toHaveLength(1);
  });

  it("plays through the chosen output, also after the engine has crashed", async () => {
    engine.setOutput({ deviceId: "usb", label: "USB headphones" });
    await start();
    expect(last("setOutput")).toMatchObject({ label: "USB headphones" });
    crash();
    sent = [];
    await start();
    expect(last("setOutput")).toMatchObject({ label: "USB headphones" });
    engine.setOutput(null);
    expect(last("setOutput")).toMatchObject({ label: null });
  });

  describe("with a microphone to hear", () => {
    const status = (input: EngineStatus["input"]): EngineStatus => ({
      position: { play: 0, revision: 0, isPlaying: false, startFrame: 0, startsAtMs: 0 },
      isResting: false,
      input,
    });

    it("plays it through the chosen track, also in a song that stands still", async () => {
      engine.setInputTrack("track");
      engine.hearInput(audioSong(), "USB microphone");
      await vi.waitFor(() => expect(lastScore().inputTrack).toBe(0));
      expect(last("setInput")).toMatchObject({ label: "USB microphone" });

      engine.setInputTrack(null);
      await vi.waitFor(() => expect(lastScore().inputTrack).toBeUndefined());
      engine.stopHearingInput();
      expect(last("setInput")).toMatchObject({ label: null });
    });

    it("says why it isn't heard, once", () => {
      engine.hearInput(audioSong(), "");
      report(status("heard"));
      expect(onInputLost).not.toHaveBeenCalled();
      report(status("howls"));
      report(status("howls"));
      expect(onInputLost).toHaveBeenCalledExactlyOnceWith("howls");
      expect(engine.hearsInput).toBe(false);
      expect(last("setInput")).toMatchObject({ label: null });
    });
  });

  it("says so when the engine crashes while nothing plays", () => {
    engine.prepare(pluginSong());
    crash();
    expect(onFailure).toHaveBeenCalledExactlyOnceWith(null);
  });

  it("knows a device by the same number after an edit, and gives each its own", async () => {
    const [one, two] = [createTrackInsert("chorus", "one"), createTrackInsert("tremolo", "two")];
    await start(audioSong({ inserts: [one] }));
    const [{ id }] = lastScore().tracks[0]!.devices as [EngineDevice];
    engine.loadProject(audioSong({ inserts: [two, { ...one, depth: 0.9 }] }, { masterInserts: [one] }));
    await Promise.resolve();
    const { tracks, masterDevices } = lastScore();
    expect(tracks[0]!.devices[1]).toMatchObject({ id, type: "chorus" });
    expect(new Set([...tracks[0]!.devices, ...masterDevices].map((device) => device.id)).size).toBe(3);
  });

  describe("with an effect plugin", () => {
    const place = { channelId: "track", insertId: "pump" };
    const pump = (state?: string) =>
      audioSong({ inserts: [{ ...createPluginInsert("Kickstart", "pump"), state: state && btoa(state) }] });
    const added = () => sent.filter(({ type }) => type === "addPlugin").length;

    it("loads it on tracks, shared effects and the mix, each with its own settings", async () => {
      const shared = { ...createSharedEffect("reverb", []), id: "shared" };
      const song = {
        ...pump("track"),
        masterInserts: [{ ...createPluginInsert("Kickstart", "pump"), state: btoa("mix") }],
        sharedEffects: [{ ...shared, inserts: [createPluginInsert("Kickstart", "pump")] }],
      };
      await start(song);
      expect(added()).toBe(3);
      const { tracks, masterDevices } = lastScore();
      const stateOf = (devices: readonly EngineDevice[]) =>
        sent.find(({ type, id }) => type === "addPlugin" && devices.some((d) => d.type === "plugin" && d.pluginId === id));
      expect(stateOf(tracks[0]!.devices)).toMatchObject({ path: "/Kickstart.vst3", state: "track" });
      expect(stateOf(masterDevices)).toMatchObject({ state: "mix" });
    });

    it("keeps its window's changes, reloads it after an undo, and removes it with the device", async () => {
      await start(pump("a"));
      const { id } = last("addPlugin")!;
      reportPlugin({ id: id as number, state: btoa("b") });
      expect(onPluginReport).toHaveBeenCalledWith(place, "Kickstart", { id, state: btoa("b") });
      engine.loadProject(pump("b"));
      await Promise.resolve();
      expect(added()).toBe(1);
      engine.loadProject(pump("a"));
      await Promise.resolve();
      expect(last("addPlugin")).toMatchObject({ state: "a" });
      expect(last("removeInstrument")).toMatchObject({ id });
      engine.loadProject(audioSong());
      await Promise.resolve();
      expect(last("removeInstrument")).toMatchObject({ id: last("addPlugin")!.id });
    });

    it("opens its window, named after it and its track, once the song has it", async () => {
      engine.openPlugin(audioSong(), place);
      engine.prepare(pump());
      await vi.waitFor(() =>
        expect(last("openPlugin")).toMatchObject({ id: last("addPlugin")!.id, title: "Kickstart on Track" }),
      );
    });

    it("remembers how long it rings on, for exports", async () => {
      await start(pump());
      reportPlugin({ id: last("addPlugin")!.id as number, tailSeconds: 2 });
      expect(plugins.tailOf(place)).toBe(2);
    });

    it("leaves out one that isn't there", async () => {
      plugins.setAvailable([]);
      await start(pump());
      expect(last("addPlugin")).toBeUndefined();
      expect(lastScore().tracks[0]!.devices).toEqual([]);
    });
  });

  describe("with a plugin", () => {
    const withState = (state?: string) => pluginSong({ name: "Serum", state: state && btoa(state) });
    const pluginMessages = () =>
      sent.filter(({ type }) => /Plugin$|Instrument$/.test(type)).map(({ type, id }) => [type, id]);

    it("loads it with its settings before the notes that need it", async () => {
      await start(withState("warm"));
      expect(last("addPlugin")).toMatchObject({ path: "/Serum.vst3", state: "warm" });
      expect(sent.indexOf(last("addPlugin")!)).toBeLessThan(sent.indexOf(last("setScore")!));
      expect(lastScore().tracks[1]!.instrumentId).toBe(last("addPlugin")!.id);
      expect(lastScore().notes).toHaveLength(1);
    });

    it("lets the rest of the song wait for it as soon as it says that it sounds late", async () => {
      await start(withState("a"));
      expect(lastScore().latencySeconds).toBe(0);
      reportPlugin({ id: 1, latencySeconds: 0.02 });
      await Promise.resolve();
      expect(lastScore()).toMatchObject({
        latencySeconds: 0.02,
        tracks: [{ holdBackSeconds: 0.02 }, { holdBackSeconds: 0 }],
      });
      expect(onPluginReport).not.toHaveBeenCalled();
    });

    it("keeps it when its own changes come back with the song, and reloads it after an undo", async () => {
      await start(withState("a"));
      reportPlugin({ id: 1, state: btoa("b") });
      reportPlugin({ id: 1, state: btoa("c") });
      expect(onPluginReport).toHaveBeenCalledWith({ channelId: "lead" }, "Serum", { id: 1, state: btoa("b") });
      for (const state of ["b", "c"]) {
        engine.loadProject(withState(state));
        await Promise.resolve();
      }
      expect(pluginMessages()).toEqual([["addPlugin", 1]]);

      engine.loadProject(withState("b"));
      await Promise.resolve();
      expect(last("addPlugin")).toMatchObject({ id: 2, state: "b" });
      expect(sent.slice(-2)).toMatchObject([{ type: "setScore" }, { type: "removeInstrument", id: 1 }]);
    });

    it("knows that the user is changing it until the song does too, or it is gone", async () => {
      await start(withState("a"));
      reportPlugin({ id: 1, isChanging: true });
      expect(plugins.isChanging({ channelId: "lead" })).toBe(true);
      reportPlugin({ id: 1, state: btoa("b") });
      expect(plugins.isChanging({ channelId: "lead" })).toBe(false);

      reportPlugin({ id: 1, isChanging: true });
      engine.loadProject(withState("other"));
      await Promise.resolve();
      expect(plugins.isChanging({ channelId: "lead" })).toBe(false);
    });

    it("removes it with its track", async () => {
      await start(withState());
      engine.loadProject(audioSong());
      await Promise.resolve();
      expect(pluginMessages()).toEqual([["addPlugin", 1], ["removeInstrument", 1]]);
    });

    it("opens its window without playing, also for a track that gets it a moment later", async () => {
      engine.openPlugin(pluginSong(undefined, { plugin: undefined }), { channelId: "lead" });
      await vi.waitFor(() => expect(last("addAudio")).toBeDefined());
      expect(last("openPlugin")).toBeUndefined();
      engine.prepare(withState());
      await vi.waitFor(() => expect(last("openPlugin")).toMatchObject({ id: 2, title: "Lead" }));
      await vi.waitFor(() => expect(lastScore().tracks[1]!.instrumentId).toBe(2));
      expect(last("play")).toBeUndefined();
    });
  });

  describe("with a built-in instrument", () => {
    const withInstrument = (instrumentId: InstrumentId, ...velocities: number[]) => {
      const song = pluginSong(undefined, { plugin: undefined, instrumentId });
      const [clip] = song.tracks[1]!.clips;
      const notes = velocities.map((velocity, index) => ({
        id: `note-${index}`,
        pitch: 36,
        startBeat: index,
        durationBeats: 1,
        velocity,
      }));
      return pluginSong(undefined, {
        plugin: undefined,
        instrumentId,
        clips: [{ ...clip!, notes } as MidiClip],
      });
    };
    const samples = () => sent.filter(({ type }) => type === "addSample");

    it("sends a synth once, and another when the track gets one", async () => {
      await start(withInstrument("saw-lead", 100));
      expect(last("addSynth")).toEqual({ type: "addSynth", id: 1, patch: SYNTH_PATCHES["saw-lead"] });
      expect(lastScore().tracks[1]!.instrumentId).toBe(1);
      engine.loadProject(withInstrument("saw-lead", 100, 50));
      engine.loadProject(withInstrument("sub-bass", 100, 50));
      await vi.waitFor(() => expect(lastScore().tracks[1]!.instrumentId).toBe(2));
      expect(sent.filter(({ type }) => type === "addSynth")).toHaveLength(2);
      expect(last("removeInstrument")).toMatchObject({ id: 1 });
    });

    it("sends each drum that the song hits before it starts", async () => {
      await start(withInstrument("drum-kit", 100, 50));
      expect(samples()).toHaveLength(1);
      expect(samples()[0]).toMatchObject({ id: 1, pitch: 36, playbackRate: 44_100 / 48_000 });
      expect(sent.indexOf(samples()[0]!)).toBeLessThan(sent.indexOf(last("play")!));
    });

    it("sends the keys of the piano for each touch, also ones that an edit adds", async () => {
      await start(withInstrument("piano", 60));
      expect(samples()).toHaveLength(1);
      const [soft] = samples();
      engine.loadProject(withInstrument("piano", 60, 70, 100));
      await vi.waitFor(() => expect(samples()).toHaveLength(2));
      const [, loud] = samples();
      expect(loud).toMatchObject({ id: 1, pitch: 36, minVelocity: soft!.maxVelocity });
      expect(loud!.audioId).not.toBe(soft!.audioId);
    });

    it("plays on without a piano that can't be loaded, and tries again the next time", async () => {
      loadPiano.mockRejectedValueOnce(new Error("gone"));
      await start(withInstrument("piano", 60));
      expect(samples()).toEqual([]);
      engine.stop();
      sent = [];
      await start(withInstrument("piano", 60));
      expect(samples()).toHaveLength(1);
    });

    describe("played by hand", () => {
      const keys = () => sent.filter(({ type }) => /^note|^stop/.test(type)).map(({ type }) => type);

      it("sounds without playback, as soon as the instrument is there", async () => {
        engine.prepare(withInstrument("saw-lead", 100));
        engine.noteOn("lead", 60, 127);
        engine.noteOff("lead", 60);
        expect(keys()).toEqual([]);
        await vi.waitFor(() => expect(keys()).toEqual(["noteOn", "noteOff"]));
        expect(last("noteOn")).toEqual({ type: "noteOn", id: 1, pitch: 60, velocity: 1 });
        const types = sent.map(({ type }) => type);
        expect(types.indexOf("setScore")).toBeLessThan(types.indexOf("noteOn"));
        engine.noteOn("lead", 64, 127);
        expect(last("noteOn")).toMatchObject({ pitch: 64 });
        engine.stop();
        expect(keys().at(-1)).toBe("stop");
        expect(last("play")).toBeUndefined();
      });

      it("waits for a drum that the song doesn't use", async () => {
        engine.prepare(withInstrument("drum-kit", 100));
        await vi.waitFor(() => expect(samples()).toHaveLength(1));
        engine.noteOn("lead", 38, 100);
        expect(keys()).toEqual([]);
        await vi.waitFor(() => expect(keys()).toEqual(["noteOn"]));
        expect(samples()).toHaveLength(2);
        expect(sent.indexOf(samples()[1]!)).toBeLessThan(sent.indexOf(last("noteOn")!));
      });

      it("skips a track that is gone", async () => {
        engine.prepare(withInstrument("saw-lead", 100));
        engine.noteOn("gone", 60, 100);
        engine.noteOn("lead", 60, 100);
        await vi.waitFor(() => expect(keys()).toEqual(["noteOn"]));
      });
    });

    it("lets it stand in for a plugin that isn't there", async () => {
      await start(pluginSong({ name: "Massive" }));
      expect(last("addPlugin")).toBeUndefined();
      expect(last("addSynth")).toMatchObject({ id: lastScore().tracks[1]!.instrumentId });
    });
  });
});

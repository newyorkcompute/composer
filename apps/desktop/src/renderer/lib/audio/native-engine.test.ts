import type { EngineScore, EngineStatus } from "@composer/engine";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Commands stay readable here: each message is the call that made it. */
type Sent = { type: string; [key: string]: unknown };
const loadClipAudio = vi.hoisted(() => vi.fn());

vi.mock("@composer/engine", () => ({
  EngineCommands: class {
    configure = () => ({ type: "configure" });
    addAudio = (id: number) => [{ type: "addAudio", id }];
    removeAudio = (id: number) => ({ type: "removeAudio", id });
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

import { NativeEngine } from "./native-engine";
import { audioClip, audioSong } from "./native-test-song";

const audio = { numberOfChannels: 1, getChannelData: () => new Float32Array(1) };

describe("NativeEngine", () => {
  let sent: Sent[];
  let engine: NativeEngine;
  let report: (status: EngineStatus) => void;
  let crash: () => void;
  const onFailure = vi.fn();
  const last = (type: string) => sent.findLast((message) => message.type === type);
  const lastScore = () => last("setScore")!.score as EngineScore;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    loadClipAudio.mockResolvedValue(audio);
    sent = [];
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
        onExit: (listener) => {
          crash = listener;
          return () => {};
        },
      },
      onFailure,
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

  it("sends the audio, the song and the start, then follows the engine's position", async () => {
    await start(audioSong(), 2, 4);
    expect(sent.map(({ type }) => type)).toEqual([
      "configure", "addAudio", "addAudio", "addAudio", "setScore", "play",
    ]);
    expect(lastScore().regions).toHaveLength(1);
    expect(last("play")).toMatchObject({ fromSeconds: 1, countInSeconds: 2 });
    expect((last("play")!.countInClicks as unknown[])).toHaveLength(4);
    expect(engine.isPlaying()).toBe(true);
    expect(engine.getCurrentBeat()).toBeCloseTo(3, 1);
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

  it("plays on without a clip whose file can't be read", async () => {
    loadClipAudio.mockRejectedValue(new Error("gone"));
    await start();
    expect(lastScore().regions).toEqual([]);
    expect(engine.isPlaying()).toBe(true);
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
});

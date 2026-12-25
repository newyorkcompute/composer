import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";

import { enginePath } from "../scripts/build.mjs";
import type { EngineNote, EngineScore } from "./score";
import {
  commands,
  play,
  PLUGIN_ID,
  renderOffline,
  renderSong,
  SAMPLE_RATE,
  score,
  setUp,
  START_FRAMES,
  startLiveEngine,
  testPluginPath,
} from "./test-engine";

const frames = (seconds: number) => Math.round(seconds * SAMPLE_RATE);

function note(changes: Partial<EngineNote> = {}): EngineNote {
  const middleC = { pitch: 60, velocity: 0.5 };
  return { track: 0, startSeconds: 0.25, durationSeconds: 0.25, ...middleC, ...changes };
}

/** One centered track with these notes. The test plugin puts out their velocity while they last. */
function notesSong(notes: EngineNote[], changes: Partial<EngineScore> = {}): EngineScore {
  return score({
    regions: [],
    tracks: [{ gain: Math.SQRT2, pan: 0, group: null, pluginId: PLUGIN_ID, devices: [] }],
    notes,
    ...changes,
  });
}

function level(value: number): Uint8Array {
  const state = Buffer.alloc(12);
  // How long the sound's part is, that part, then the controls' part, which is the same here.
  state.writeUInt32LE(4, 0);
  state.writeFloatLE(value, 4);
  state.writeFloatLE(value, 8);
  return state;
}

const audio = [...setUp(), commands.addPlugin(PLUGIN_ID, testPluginPath)];

/** Where the sound changes, in frames, and to what. */
function steps(samples: Float32Array): [frame: number, value: number][] {
  const found: [number, number][] = [];
  let last = 0;
  samples.forEach((sample, frame) => {
    if (Math.abs(sample - last) > 1e-4) found.push([frame, Number(sample.toFixed(3))]);
    last = sample;
  });
  return found;
}

describe("notes", () => {
  it("start and end on their own samples", () => {
    const [left, right] = renderSong(notesSong([note()]), { audio });
    expect(steps(left)).toEqual([
      [frames(0.25), 0.5],
      [frames(0.5), 0],
    ]);
    expect(right).toEqual(left);
  });

  it("can be shorter than a block, sound together, and repeat without a gap", () => {
    const notes = [
      note({ startSeconds: 0.1, durationSeconds: 0.001 }),
      note({ startSeconds: 0.2, durationSeconds: 0.1, velocity: 0.25 }),
      note({ startSeconds: 0.2, durationSeconds: 0.2, velocity: 0.125, pitch: 64 }),
      note({ startSeconds: 0.3, durationSeconds: 0.1, velocity: 0.5 }),
    ];
    const [left] = renderSong(notesSong(notes), { audio });
    expect(steps(left)).toEqual([
      [frames(0.1), 0.5],
      [frames(0.101), 0],
      [frames(0.2), 0.375],
      [frames(0.3), 0.625],
      [frames(0.4), 0],
    ]);
  });

  it("let the later one ring where two of a pitch overlap", () => {
    const notes = [note(), note({ startSeconds: 0.4, durationSeconds: 0.4, velocity: 0.25 })];
    const [left] = renderSong(notesSong(notes), { audio });
    expect(steps(left)).toEqual([
      [frames(0.25), 0.5],
      [frames(0.4), 0.25],
      [frames(0.8), 0],
    ]);
  });

  it("end with the cycle, and start again with it", () => {
    const cycle = { startSeconds: 0, endSeconds: 0.4 };
    const [left] = renderSong(notesSong([note({ durationSeconds: 1 })], { cycle }), {
      audio,
      seconds: 0.9,
    });
    expect(steps(left)).toEqual([
      [frames(0.25), 0.5],
      [frames(0.4), 0],
      [frames(0.65), 0.5],
      [frames(0.8), 0],
    ]);
  });

  it("end even when a block does just where the song ends", () => {
    const blockEnd = 64 * 512;
    // What comes out has been through the limiter, which looks this far ahead.
    const limiterFrames = frames(0.005);
    const endFrames = blockEnd + limiterFrames - START_FRAMES;
    const [left] = renderOffline([
      ...audio,
      commands.setScore(notesSong([note({ durationSeconds: 9 })], { endSeconds: endFrames / SAMPLE_RATE })),
      play(),
      commands.render(1),
    ]);
    expect(steps(left)).toEqual([
      [START_FRAMES + frames(0.25), 0.5],
      [blockEnd + limiterFrames, 0],
    ]);
  });

  it("go through the volume of their track", () => {
    const tracks = [{ gain: Math.SQRT2 / 2, pan: 0, group: null, pluginId: PLUGIN_ID, devices: [] }];
    const [left] = renderSong(notesSong([note()], { tracks }), { audio });
    expect(steps(left)[0]).toEqual([frames(0.25), 0.25]);
  });

  it.each([
    ["is deleted", () => commands.setScore(notesSong([]))],
    ["is stopped", () => commands.stop()],
    ["loses its track", () => commands.setScore(notesSong([], { tracks: [] }))],
  ])("end when one that sounds %s", (_, change) => {
    const [left] = renderOffline([
      ...audio,
      commands.setScore(notesSong([note({ startSeconds: 0, durationSeconds: 3 })])),
      play(),
      commands.render(0.5),
      change(),
      commands.render(0.5),
    ]);
    expect(left[frames(0.4)]).toBeCloseTo(0.5, 4);
    expect(left.at(-1)).toBe(0);
  });

  it("sound on through an edit elsewhere", () => {
    const held = note({ startSeconds: 0, durationSeconds: 3 });
    const [left] = renderOffline([
      ...audio,
      commands.setScore(notesSong([held])),
      play(),
      commands.render(0.5),
      commands.setScore(notesSong([held, note({ startSeconds: 2, pitch: 70 })])),
      commands.render(0.5),
    ]);
    expect(steps(left)).toEqual([[START_FRAMES, 0.5]]);
  });
});

describe("plugins", () => {
  let engine: ReturnType<typeof startLiveEngine> | null = null;
  afterEach(() => engine?.close());

  it("start with their saved sound", () => {
    const saved = [...setUp(), commands.addPlugin(PLUGIN_ID, testPluginPath, level(0.5))];
    const [left] = renderSong(notesSong([note()]), { audio: saved });
    expect(steps(left)[0]).toEqual([frames(0.25), 0.25]);
  });

  it("report their settings once the user has changed them", async () => {
    engine = startLiveEngine();
    engine.send(...audio, commands.openPlugin(PLUGIN_ID, "Test"));
    const { plugins } = engine;
    // The test plugin turns itself down when its window opens, and has no window to show.
    await vi.waitFor(() => expect(plugins).toHaveLength(2), 5000);
    expect(plugins).toEqual([
      { id: PLUGIN_ID, problem: "the plugin has no window", isLoaded: true },
      { id: PLUGIN_ID, state: Buffer.from(level(0.5)).toString("base64") },
    ]);
  });

  it("say whether they play notes", () => {
    const ask = (path: string) => spawnSync(enginePath, ["--is-instrument", path]).status;
    expect(ask(testPluginPath)).toBe(0);
    expect(ask("/no/such/plugin.vst3")).toBe(1);
  });

  it("leave the rest of the song playing when they can't be loaded", async () => {
    engine = startLiveEngine();
    engine.send(
      ...setUp(new Float32Array(SAMPLE_RATE).fill(0.5)),
      commands.addPlugin(PLUGIN_ID, "/no/such \"plugin\".vst3"),
      commands.setScore({ ...notesSong([note()]), regions: score().regions }),
      play(),
    );
    const { levels } = await engine.status(({ levels }) => (levels?.peaks[0]?.[0] ?? 0) > 0);
    expect(levels!.peaks[0]![0]).toBeCloseTo(0.5, 3);
    expect(engine.plugins).toEqual([{ id: PLUGIN_ID, problem: expect.any(String), isLoaded: false }]);
  });
});

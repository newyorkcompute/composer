import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { enginePath } from "../scripts/build.mjs";
import type { EngineNote, EngineScore, EngineSetting } from "./score";
import { pluginListSchema, WRONG_PROCESSOR_EXIT_CODE } from "./status";
import {
  commands,
  play,
  PLUGIN_ID,
  region,
  renderOffline,
  renderSong,
  reportsOf,
  SAMPLE_RATE,
  score,
  setUp,
  START_FRAMES,
  startLiveEngine,
  TEST_EFFECT,
  TEST_INSTRUMENT,
  testPluginPath,
  testPluginState as level,
  track,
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
    tracks: [track({ instrumentId: PLUGIN_ID })],
    notes,
    ...changes,
  });
}

const audio = [...setUp(), commands.addPlugin(PLUGIN_ID, TEST_INSTRUMENT)];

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
    const tracks = [track({ gain: Math.SQRT2 / 2, instrumentId: PLUGIN_ID })];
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

describe("notes played by hand", () => {
  const LIMITER_FRAMES = frames(0.005);
  const noteOn = (velocity: number, pitch = 60) => commands.noteOn(PLUGIN_ID, pitch, velocity);
  const noteOff = (pitch = 60) => commands.noteOff(PLUGIN_ID, pitch);
  /** Renders after each group of messages for this long, and says where the sound changes. */
  const stepsOf = (seconds: number, ...groups: Uint8Array[][]) =>
    steps(
      renderOffline([
        ...audio,
        ...groups.flatMap((messages) => [...messages, commands.render(seconds)]),
      ])[0],
    );
  /** Renders in whole blocks, in which those notes begin and end. */
  const BLOCKS = (10 * 512) / SAMPLE_RATE;
  const at = (group: number) => group * 10 * 512 + LIMITER_FRAMES;

  it("sound at once while the song is stopped, until they are let go", () => {
    const found = stepsOf(
      BLOCKS,
      [commands.setScore(notesSong([]))],
      [noteOn(0.5)],
      [noteOn(0.25, 64)],
      [noteOff()],
      [noteOff(64)],
    );
    expect(found).toEqual([
      [at(1), 0.5],
      [at(2), 0.75],
      [at(3), 0.25],
      [at(4), 0],
    ]);
  });

  it("are heard even when a key is let go of right away", () => {
    const found = stepsOf(BLOCKS, [commands.setScore(notesSong([]))], [noteOn(0.5), noteOff()]);
    expect(found.map(([, value]) => value)).toEqual([0.5, 0]);
  });

  it("sound on when the song starts, changes, or ends the same note", () => {
    const short = note({ startSeconds: 0.1, durationSeconds: 0.1, velocity: 0.25 });
    const found = stepsOf(
      0.5,
      [commands.setScore(notesSong([short]))],
      [noteOn(0.5)],
      [play()],
      [commands.setScore(notesSong([short, note({ startSeconds: 3 })]))],
      [noteOff()],
    );
    expect(found.map(([, value]) => value)).toEqual([0.5, 0.25, 0]);
    expect(found[2]![0]).toBeGreaterThanOrEqual(frames(2));
  });

  it("reach an engine that runs", async () => {
    const engine = startLiveEngine();
    engine.send(...audio, commands.setScore(notesSong([])));
    await engine.status(({ levels }) => levels !== undefined);
    for (let pitch = 40; pitch < 50; pitch += 1) engine.send(noteOn(0.05, pitch));
    const { position } = await engine.status(({ levels }) => (levels?.peaks[0]?.[0] ?? 0) > 0.49);
    expect(position.isPlaying).toBe(false);
    for (let pitch = 40; pitch < 50; pitch += 1) engine.send(noteOff(pitch));
    await engine.status(({ levels }) => levels?.peaks[0]?.[0] === 0);
    await engine.close();
  });

  it.each([
    ["stops", () => commands.stop()],
    ["loses the track", () => commands.setScore(notesSong([], { tracks: [] }))],
  ])("end when someone %s", (_, change) => {
    const found = stepsOf(0.25, [commands.setScore(notesSong([])), noteOn(0.5)], [change()]);
    expect(found.at(-1)![1]).toBe(0);
  });
});

describe("plugins", () => {
  let engine: ReturnType<typeof startLiveEngine> | null = null;
  afterEach(() => engine?.close());

  it("start with their saved sound", () => {
    const saved = [...setUp(), commands.addPlugin(PLUGIN_ID, TEST_INSTRUMENT, level(0.5))];
    const [left] = renderSong(notesSong([note()]), { audio: saved });
    expect(steps(left)[0]).toEqual([frames(0.25), 0.25]);
  });

  it("report their settings once the user has changed them", async () => {
    engine = startLiveEngine();
    engine.send(...audio, commands.openPlugin(PLUGIN_ID, "Test"));
    const { plugins } = engine;
    // The test plugin turns itself down when its window opens, and has no window to show.
    await vi.waitFor(() => expect(plugins).toHaveLength(3), 5000);
    expect(plugins).toEqual([
      { id: PLUGIN_ID, problem: "the plugin has no window", isLoaded: true },
      { id: PLUGIN_ID, isChanging: true },
      {
        id: PLUGIN_ID,
        state: Buffer.from(level(0.5)).toString("base64"),
        turned: [{ id: 0, value: 0.5 }],
      },
    ]);
  });

  it("don't count as changed by what they do while they load", async () => {
    engine = startLiveEngine();
    const { plugins } = engine;
    engine.send(...audio, commands.listSettings(PLUGIN_ID));
    // It answers once the plugin has loaded.
    const answer = expect.objectContaining({ settings: expect.any(Array) });
    await vi.waitFor(() => expect(plugins).toContainEqual(answer), 5000);
    // Longer than a change has to rest before it is reported.
    await new Promise((resolve) => setTimeout(resolve, 800));
    expect(plugins).toEqual([answer]);
  });

  it("report how late they sound, at the start and when it changes", async () => {
    engine = startLiveEngine();
    const { plugins } = engine;
    engine.send(...setUp(), commands.addPlugin(PLUGIN_ID, TEST_INSTRUMENT, level(1, 480)));
    await vi.waitFor(() => expect(plugins).toEqual([{ id: PLUGIN_ID, latencySeconds: 0.01 }]), 5000);
    // It then doubles.
    engine.send(commands.openPlugin(PLUGIN_ID, "Test"));
    await vi.waitFor(
      () => expect(plugins).toContainEqual({ id: PLUGIN_ID, latencySeconds: 0.02 }),
      5000,
    );
  });

  it("stay in time with a track that waits for them", () => {
    const late = 480 / SAMPLE_RATE;
    const [left] = renderSong(
      notesSong([note({ track: 1 })], {
        tracks: [track({ holdBackSeconds: late }), track({ instrumentId: PLUGIN_ID })],
        regions: [region({ startSeconds: 0.25, durationSeconds: 0.25 })],
        latencySeconds: late,
      }),
      {
        audio: [
          ...setUp(new Float32Array(SAMPLE_RATE / 4).fill(0.25)),
          commands.addPlugin(PLUGIN_ID, TEST_INSTRUMENT, level(1, 480)),
        ],
      },
    );
    expect(steps(left)).toEqual([
      [frames(0.25 + late), 0.75],
      [frames(0.5 + late), 0],
    ]);
  });

  describe("have settings", () => {
    const LEVEL = 0;
    const COLOR = 1;
    const ask = (...messages: Uint8Array[]) => reportsOf([...audio, ...messages]);

    it("that can be listed, without what only stands for a MIDI controller", () => {
      expect(ask(commands.listSettings(PLUGIN_ID))).toEqual([
        {
          id: PLUGIN_ID,
          settings: [
            { id: LEVEL, name: "Level", units: "%", value: 1, text: "100" },
            { id: COLOR, name: "Color", units: "ﾀ", value: 0, text: "Grün 🌿" },
          ],
        },
      ]);
    });

    it("that say how they look at other values, whatever their letters", () => {
      expect(
        ask(
          commands.readSettings(PLUGIN_ID, [LEVEL, COLOR], { steps: 2 }),
          commands.readSettings(PLUGIN_ID, [LEVEL], { from: 0.2, to: 0.3, steps: 1 }),
        ),
      ).toEqual([
        { id: PLUGIN_ID, texts: [["-∞", "50", "100"], ["Grün 🌿", '€ "Rot"', "R\uFFFD~"]] },
        { id: PLUGIN_ID, texts: [["20", "30"]] },
      ]);
    });

    it("that change the sound, and are saved with it", () => {
      const change = commands.changeSetting(PLUGIN_ID, LEVEL, 0.5);
      const [left] = renderSong(notesSong([note()]), { audio: [...audio, change] });
      expect(steps(left)[0]).toEqual([frames(0.25), 0.25]);
      expect(
        ask(change, commands.setScore(notesSong([])), commands.render(0.1), commands.savePlugin(PLUGIN_ID)),
      ).toEqual([{ id: PLUGIN_ID, state: Buffer.from(level(0.5)).toString("base64") }]);
    });
  });

  describe("have knobs that the song moves", () => {
    const LEVEL = 0;
    const HELD = note({ startSeconds: 0, durationSeconds: 3, velocity: 1 });
    const curve = {
      base: 0.8,
      points: [
        { atSeconds: 0.5, value: 0.2, shape: "set" as const },
        { atSeconds: 1, value: 0.6, shape: "linear" as const },
      ],
    };
    const moving = (setting: EngineSetting, changes: Partial<EngineScore> = {}) =>
      notesSong([HELD], {
        tracks: [track({ instrumentId: PLUGIN_ID, instrumentKnobs: [{ id: LEVEL, setting }] })],
        ...changes,
      });
    /** How long a plugin may go without a look at its knobs. */
    const STEP = 128;

    it("along a curve, in small steps", () => {
      const [left] = renderSong(moving(curve), { audio });
      expect(left[frames(0.4)]).toBeCloseTo(0.8, 4);
      expect(left[frames(0.5) + STEP]).toBeCloseTo(0.2, 2);
      expect(left[frames(0.75)]).toBeCloseTo(0.4, 2);
      expect(left[frames(1.2)]).toBeCloseTo(0.6, 4);
      const ramp = left.subarray(frames(0.6), frames(0.9));
      const changes = [0, ...steps(ramp).map(([frame]) => frame), ramp.length];
      const gaps = changes.slice(1).map((frame, index) => frame - changes[index]!);
      expect(Math.max(...gaps)).toBeLessThanOrEqual(STEP);
    });

    it("back to their start with the cycle, before its first note", () => {
      const cycle = { startSeconds: 0, endSeconds: 0.85 };
      const [left] = renderSong(moving(curve, { cycle }), { audio });
      expect(left[frames(0.85) - 1]).toBeCloseTo(0.48, 2);
      expect(left[frames(0.85) + 1]).toBeCloseTo(0.8, 4);
    });

    it("from the middle of a curve, and back to their own place after a stop", () => {
      const [left] = renderOffline([
        ...audio,
        commands.setScore(moving(curve, { notes: [note({ startSeconds: 0.75, velocity: 1 })] })),
        play(0.75),
        commands.render(0.1),
        commands.stop(),
        commands.noteOn(PLUGIN_ID, 60, 1),
        commands.render(0.5),
      ]);
      expect(left[START_FRAMES + STEP]).toBeCloseTo(0.4, 2);
      expect(left.at(-1)).toBeCloseTo(0.8, 4);
    });

    it("through an edit as if nothing had happened", () => {
      const song = moving({ base: 0.2, points: [
        { atSeconds: 0, value: 0.2, shape: "set" },
        { atSeconds: 2, value: 0.8, shape: "linear" },
      ] });
      const [left] = renderOffline([
        ...audio,
        commands.setScore(song),
        play(),
        commands.render(0.5),
        commands.setScore({ ...song, revision: 2 }),
        commands.render(0.5),
      ]);
      for (let frame = START_FRAMES + STEP; frame < left.length; frame += 50) {
        expect(left[frame]).toBeCloseTo(0.2 + ((frame - START_FRAMES) / SAMPLE_RATE) * 0.3, 2);
      }
    });

    it("and leave them to the user while a curve stands still", () => {
      const [left] = renderOffline([
        ...audio,
        commands.setScore(moving(0.8)),
        play(),
        commands.render(0.5),
        commands.changeSetting(PLUGIN_ID, LEVEL, 0.3),
        commands.render(0.5),
      ]);
      expect(left[frames(0.4)]).toBeCloseTo(0.8, 4);
      expect(left.at(-1)).toBeCloseTo(0.3, 4);
    });

    it("but not more than the engine has room for", () => {
      const instrumentKnobs = Array.from({ length: 65 }, (_, id) => ({ id, setting: 0 }));
      const song = notesSong([], { tracks: [track({ instrumentId: PLUGIN_ID, instrumentKnobs })] });
      expect(() => renderSong(song, { audio })).toThrow("too many knobs");
    });
  });

  it("can be listed, however many share a file", () => {
    const ask = (path: string) => spawnSync(enginePath, ["--list-plugins", path]);
    expect(pluginListSchema.parse(JSON.parse(ask(testPluginPath).stdout.toString()))).toEqual([
      { classId: expect.any(String), name: "Composer test", kind: "instrument" },
      { classId: TEST_EFFECT.classId, name: "Composer test effect", kind: "effect" },
    ]);
    expect(ask("/no/such/plugin.vst3").status).toBe(1);
  });

  it.runIf(process.platform === "darwin")("say when they are made for another processor", () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "composer-other-processor-"));
    try {
      const plugin = path.join(folder, "other.vst3");
      fs.cpSync(testPluginPath, plugin, { recursive: true });
      const program = path.join(plugin, "Contents/MacOS/test-plugin");
      const code = fs.readFileSync(program);
      // The kind of processor comes second in the file. This one is PowerPC, which no Mac runs now.
      code.writeUInt32LE(18, 4);
      fs.writeFileSync(program, code);
      expect(spawnSync(enginePath, ["--list-plugins", plugin]).status).toBe(WRONG_PROCESSOR_EXIT_CODE);
    } finally {
      fs.rmSync(folder, { recursive: true, force: true });
    }
  });

  it("leave the rest of the song playing when they can't be loaded", async () => {
    engine = startLiveEngine();
    engine.send(
      ...setUp(new Float32Array(SAMPLE_RATE).fill(0.5)),
      commands.addPlugin(PLUGIN_ID, { path: "/no/such \"plugin\".vst3", kind: "instrument" }),
      commands.setScore({ ...notesSong([note()]), regions: score().regions }),
      play(),
    );
    const { levels } = await engine.status(({ levels }) => (levels?.peaks[0]?.[0] ?? 0) > 0);
    expect(levels!.peaks[0]![0]).toBeCloseTo(0.5, 3);
    expect(engine.plugins).toEqual([{ id: PLUGIN_ID, problem: expect.any(String), isLoaded: false }]);
  });
});

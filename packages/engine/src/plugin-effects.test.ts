import { afterEach, describe, expect, it, vi } from "vitest";

import { EngineCommands } from "./commands";
import type { EnginePluginDevice, EngineScore } from "./score";
import {
  bus,
  CLICK_ID,
  commands,
  countingAudio,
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
  testPluginState,
  track,
} from "./test-engine";

const frames = (seconds: number) => Math.round(seconds * SAMPLE_RATE);
/** At 120 BPM. */
const beatAt = (frame: number) => frame / SAMPLE_RATE / 0.5;

const LOUDNESS = 0.4;
/** The test effect turns the left side down by half, and says the beat on the right. */
const audio = [
  ...setUp(new Float32Array(4 * SAMPLE_RATE).fill(LOUDNESS)),
  commands.addPlugin(PLUGIN_ID, TEST_EFFECT, testPluginState(0.5)),
];

const effect = (changes: Partial<EnginePluginDevice> = {}): EnginePluginDevice => ({
  id: 7,
  type: "plugin",
  pluginId: PLUGIN_ID,
  lateSeconds: 0,
  ...changes,
});

function effectSong(changes: Partial<EngineScore> = {}): EngineScore {
  return score({
    tracks: [track({ devices: [effect()] })],
    regions: [region({ durationSeconds: 4 })],
    ...changes,
  });
}

/** Plays `before` for a second, then changes to `after`. */
const renderEdit = (before: EngineScore, after: EngineScore) =>
  renderOffline([
    ...audio,
    commands.setScore(before),
    play(),
    commands.render(1),
    commands.setScore(after),
    commands.render(0.5),
  ]);

function largestJump(samples: Float32Array): number {
  return samples.reduce(
    (most, sample, index) => (index === 0 ? 0 : Math.max(most, Math.abs(sample - samples[index - 1]!))),
    0,
  );
}

describe("effect plugins", () => {
  it.each([
    ["a track", effectSong()],
    ["a group", effectSong({ tracks: [track({ group: 0 })], groups: [bus({ devices: [effect()] })] })],
    ["the whole mix", effectSong({ tracks: [track()], masterDevices: [effect()] })],
  ])("work on the sound of %s", (_, song) => {
    const [left] = renderSong(song, { audio });
    expect(left[frames(0.5)]).toBeCloseTo(LOUDNESS / 2, 4);
  });

  it("know which beat they hear, also when the sound reaches them late", () => {
    const [, right] = renderSong(effectSong(), { audio });
    const devices = [effect({ lateSeconds: 0.1 })];
    const [, late] = renderSong(effectSong({ tracks: [track({ devices })] }), { audio });
    for (const frame of [frames(0.25), frames(0.6), frames(1.2)]) {
      expect(right[frame]).toBeCloseTo(beatAt(frame) / 100, 5);
      expect(late[frame]).toBeCloseTo(beatAt(frame - frames(0.1)) / 100, 5);
    }
  });

  it("move their knobs in time with the sound, also when it reaches them late", () => {
    const setting = {
      base: 1,
      points: [
        { atSeconds: 0.2, value: 1, shape: "set" as const },
        { atSeconds: 0.7, value: 0, shape: "linear" as const },
      ],
    };
    const songWith = (lateSeconds: number) =>
      effectSong({ tracks: [track({ devices: [effect({ lateSeconds, knobs: [{ id: 0, setting }] })] })] });
    const [left] = renderSong(songWith(0), { audio });
    const [late] = renderSong(songWith(0.1), { audio });
    for (const [seconds, level] of [[0.1, 1], [0.45, 0.5], [0.6, 0.2], [0.9, 0]] as const) {
      expect(left[frames(seconds)]).toBeCloseTo(LOUDNESS * level, 2);
      expect(late[frames(seconds + 0.1)]).toBeCloseTo(LOUDNESS * level, 2);
    }
  });

  it("go back with the cycle on the very sample", () => {
    const cycle = { startSeconds: 0, endSeconds: 0.51 };
    const [, right] = renderSong(effectSong({ cycle }), { audio });
    const end = frames(cycle.endSeconds);
    expect(right[end - 1]).toBeCloseTo(beatAt(end - 1) / 100, 5);
    expect(right[end]).toBeCloseTo(0, 5);
  });

  it("hear the end of a pass before they go back with the cycle, when the sound is late", () => {
    const cycle = { startSeconds: 0, endSeconds: 0.51 };
    const tracks = [track({ devices: [effect({ lateSeconds: 0.1 })] })];
    const [, right] = renderSong(effectSong({ cycle, tracks }), { audio });
    const end = frames(cycle.endSeconds);
    const lateEnd = end + frames(0.1);
    expect(right[end]).toBeCloseTo(beatAt(end - frames(0.1)) / 100, 5);
    expect(right[lateEnd - 1]).toBeCloseTo(beatAt(end - 1) / 100, 5);
    expect(right[lateEnd]).toBeCloseTo(0, 5);
  });

  it("can come after a whole row of others that are late", () => {
    const devices = [effect({ lateSeconds: 15 })];
    const [left] = renderSong(effectSong({ tracks: [track({ devices })] }), { audio });
    expect(left[frames(0.5)]).toBeCloseTo(LOUDNESS / 2, 4);
  });

  it("can come after every other place is taken by late ones, at the highest sample rate", () => {
    const fast = new EngineCommands(384_000);
    const devices = [effect({ lateSeconds: 64 })];
    const song = effectSong({ tracks: [track({ devices })], regions: [] });
    const reports = reportsOf([
      fast.configure(),
      ...fast.addAudio(CLICK_ID, { sides: [new Float32Array(1)] }),
      fast.addPlugin(PLUGIN_ID, TEST_EFFECT, testPluginState(0.5)),
      fast.setScore(song),
      fast.render(0.01),
    ]);
    expect(reports).not.toContainEqual(expect.objectContaining({ problem: expect.anything() }));
  });

  it("play on through an edit elsewhere as if nothing had happened", () => {
    const [left, right] = renderEdit(effectSong(), effectSong({ revision: 2 }));
    const steady = left.subarray(START_FRAMES + frames(0.01));
    for (const sample of steady) expect(sample).toBeCloseTo(LOUDNESS / 2, 5);
    expect(right.at(-1)).toBeCloseTo(beatAt(right.length - 1 - START_FRAMES) / 100, 5);
  });

  it("don't click when an edit changes what they hear", () => {
    const quiet = effectSong({ regions: [region({ durationSeconds: 4, initialGain: 0.25 })] });
    const [left] = renderEdit(effectSong(), quiet);
    const steady = left.subarray(START_FRAMES + frames(0.01));
    expect(steady[0]).toBeCloseTo(LOUDNESS / 2, 4);
    expect(steady.at(-1)).toBeCloseTo(LOUDNESS / 8, 4);
    expect(largestJump(steady)).toBeLessThan(0.002);
  });

  it("let the sound past when they can't be loaded", async () => {
    const engine = startLiveEngine();
    engine.send(
      ...setUp(new Float32Array(SAMPLE_RATE).fill(LOUDNESS)),
      commands.addPlugin(PLUGIN_ID, { path: "/no/such/plugin.vst3", kind: "effect" }),
      commands.setScore(effectSong()),
      play(),
    );
    const { levels } = await engine.status(({ levels }) => (levels?.peaks[0]?.[0] ?? 0) > 0);
    expect(levels!.peaks[0]![0]).toBeCloseTo(LOUDNESS, 3);
    await engine.close();
  });
});

describe("effect plugins that listen to another track", () => {
  const OTHER_ID = 3;
  const counting = countingAudio(2 * SAMPLE_RATE);
  /** Takes the left side of the other track away from its own, at full level. */
  const listeningAudio = [
    ...setUp(new Float32Array(2 * SAMPLE_RATE).fill(LOUDNESS)),
    ...commands.addAudio(OTHER_ID, { sides: [counting] }),
    commands.addPlugin(PLUGIN_ID, TEST_EFFECT, testPluginState(1)),
  ];
  const listening = (aheadSeconds = 0, changes: Partial<EnginePluginDevice> = {}) =>
    effect({ sidechain: { track: 1, aheadSeconds }, ...changes });
  /** The other track is muted, so that only the one with the plugin is heard. */
  const listeningSong = (changes: Partial<EngineScore> = {}) =>
    score({
      tracks: [track({ devices: [listening()] }), track({ gain: 0 })],
      regions: [region({ durationSeconds: 2 }), region({ track: 1, audioId: OTHER_ID, durationSeconds: 2 })],
      ...changes,
    });
  const heardAt = (left: Float32Array, frame: number) => LOUDNESS - left[frame]!;
  const FRAMES = [frames(0.3), frames(0.7), frames(1.1)];

  it.each([
    ["a track that comes later", listeningSong()],
    ["a group", listeningSong({ tracks: [track({ group: 0 }), track({ gain: 0 })], groups: [bus({ devices: [listening()] })] })],
    ["the whole mix", listeningSong({ tracks: [track(), track({ gain: 0 })], masterDevices: [listening()] })],
  ])("hear it while it is muted, on the very sample, from %s", (_, song) => {
    const [left] = renderSong(song, { audio: listeningAudio });
    for (const frame of FRAMES) expect(heardAt(left, frame)).toBeCloseTo(counting[frame]!, 5);
  });

  it("hear it after its devices", () => {
    const HALF_ID = 4;
    const audio = [...listeningAudio, commands.addPlugin(HALF_ID, TEST_EFFECT, testPluginState(0.5))];
    const half = effect({ id: 8, pluginId: HALF_ID });
    const tracks = [track({ devices: [listening()] }), track({ gain: 0, devices: [half] })];
    const [left] = renderSong(listeningSong({ tracks }), { audio });
    for (const frame of FRAMES) expect(heardAt(left, frame)).toBeCloseTo(counting[frame]! / 2, 5);
  });

  it("wait for it, or let it wait, to be in time", () => {
    const wait = frames(0.01);
    const [later] = renderSong(listeningSong({ tracks: [track({ devices: [listening(0.01)] }), track({ gain: 0 })] }), { audio: listeningAudio });
    const [sooner] = renderSong(
      listeningSong({
        tracks: [track({ gain: 0 }), track({ devices: [effect({ sidechain: { track: 0, aheadSeconds: -0.01 } })] })],
      }),
      { audio: listeningAudio },
    );
    for (const frame of FRAMES) {
      expect(heardAt(later, frame)).toBeCloseTo(counting[frame - wait]!, 5);
      expect(sooner[frame]).toBeCloseTo(counting[frame - wait]! - LOUDNESS, 5);
    }
  });

  it("work as before without one, and can start and stop to listen while the song plays", () => {
    const alone = listeningSong({ tracks: [track({ devices: [effect()] }), track({ gain: 0 })] });
    const samples = renderOffline([
      ...listeningAudio,
      commands.setScore(alone),
      play(),
      commands.render(0.5),
      commands.setScore(listeningSong({ revision: 2 })),
      commands.render(0.5),
      commands.setScore({ ...alone, revision: 3 }),
      commands.render(0.5),
    ])[0];
    const heard = (seconds: number) => heardAt(samples, frames(seconds));
    expect(heard(0.4)).toBeCloseTo(0, 5);
    expect(heard(0.9)).toBeCloseTo(counting[frames(0.9) - START_FRAMES]!, 5);
    expect(heard(1.4)).toBeCloseTo(0, 5);
  });

  it("keep hearing it through an edit, also when it has to wait", () => {
    const song = listeningSong({ tracks: [track({ devices: [listening(0.01)] }), track({ gain: 0 })] });
    const [left] = renderOffline([
      ...listeningAudio,
      commands.setScore(song),
      play(),
      commands.render(0.5),
      commands.setScore({ ...song, revision: 2 }),
      commands.render(0.5),
    ]);
    for (let frame = frames(0.49); frame < frames(0.55); frame += 1) {
      expect(Math.abs(heardAt(left, frame) - counting[frame - START_FRAMES - frames(0.01)]!)).toBeLessThan(1e-5);
    }
  });

  it.each([
    ["in a circle", [track({ devices: [listening()] }), track({ devices: [effect({ id: 8, sidechain: { track: 0, aheadSeconds: 0 } })] })]],
    ["to a track that isn't there", [track({ devices: [listening()] })]],
  ])("can't listen %s", (_, tracks) => {
    expect(() => renderSong(listeningSong({ tracks, regions: [] }), { audio: listeningAudio })).toThrow();
  });
});

it("an effect plugin reports a new tail once a changed setting has reached its sound", () => {
  const LEVEL = 0;
  const reports = reportsOf([
    ...audio,
    commands.setScore(effectSong()),
    play(),
    commands.render(0.1),
    commands.changeSetting(PLUGIN_ID, LEVEL, 1),
    commands.render(0.1),
  ]);
  expect(reports.filter((report) => "tailSeconds" in report)).toEqual([
    { id: PLUGIN_ID, tailSeconds: 0.05 },
    { id: PLUGIN_ID, tailSeconds: 0.1 },
  ]);
});

describe("a running effect plugin", () => {
  let engine: ReturnType<typeof startLiveEngine> | null = null;
  afterEach(() => engine?.close());

  it("reports how late it sounds, how long it rings on, and what the user sets", async () => {
    engine = startLiveEngine();
    const { plugins } = engine;
    engine.send(...setUp(), commands.addPlugin(PLUGIN_ID, TEST_EFFECT, testPluginState(1, 480)));
    const start = [
      { id: PLUGIN_ID, hasSidechain: true },
      { id: PLUGIN_ID, latencySeconds: 0.01 },
      { id: PLUGIN_ID, tailSeconds: 0.1 },
    ];
    await vi.waitFor(() => expect(plugins).toEqual(start), 5000);
    engine.send(commands.openPlugin(PLUGIN_ID, "Test"));
    const state = Buffer.from(testPluginState(0.5, 960)).toString("base64");
    await vi.waitFor(() => expect(plugins).toContainEqual({ id: PLUGIN_ID, state, turned: [{ id: 0, value: 0.5 }] }), 5000);
  });
});

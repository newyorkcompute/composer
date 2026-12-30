import { afterEach, describe, expect, it, vi } from "vitest";

import { EngineCommands } from "./commands";
import type { EnginePluginDevice, EngineScore } from "./score";
import {
  bus,
  CLICK_ID,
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
      { id: PLUGIN_ID, latencySeconds: 0.01 },
      { id: PLUGIN_ID, tailSeconds: 0.1 },
    ];
    await vi.waitFor(() => expect(plugins).toEqual(start), 5000);
    engine.send(commands.openPlugin(PLUGIN_ID, "Test"));
    const state = Buffer.from(testPluginState(0.5, 960)).toString("base64");
    await vi.waitFor(() => expect(plugins).toContainEqual({ id: PLUGIN_ID, state }), 5000);
  });
});

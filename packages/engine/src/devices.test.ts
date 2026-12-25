import fs from "node:fs";
import {
  BLOCK_FRAMES,
  EffectVoices,
  effectLatencyFrames,
  EFFECT_TYPES,
  type EffectType,
} from "@composer/effects/effect-voices";
import { describe, expect, it } from "vitest";

import type { EngineDevice, EngineScore } from "./score";
import {
  bus,
  commands,
  play,
  region,
  renderOffline,
  renderSong,
  SAMPLE_RATE,
  score,
  setUp,
  START_FRAMES,
  startLiveEngine,
  track,
} from "./test-engine";

const SETTINGS: Record<EffectType, readonly number[]> = {
  distortion: [24, 5000, 1],
  saturator: [9, 0.3, 1],
  chorus: [0.8, 0.4, 0.4],
  flanger: [0.25, 0.7, 0.5, 0.5],
  tremolo: [4, 0.6, 0.5],
  phaser: [0.4, 0.7, 0.3, 0.5],
  bitcrusher: [6, 8000, 1],
  limiter: [12, -6, 0.2],
  gate: [-10, 0.05, -20],
};

const device = (type: EffectType, settings = SETTINGS[type], id = 1): EngineDevice => ({
  id,
  type,
  settings,
});

/** A song of one track with devices on it. */
const withDevices = (...devices: EngineDevice[]) =>
  score({ tracks: [track({ devices })] });

const wave = Float32Array.from({ length: 2 * SAMPLE_RATE }, (_, index) => 0.4 * Math.sin(index / 30));
const audio = setUp(wave);
const FROM_SECONDS = 0.25;
/** Until then, a device that moves by itself is still on its way to its place in the song. */
const SETTLED = 0.3 * SAMPLE_RATE;

const wasm = new WebAssembly.Module(
  fs.readFileSync(new URL("../../effects/src/effects.wasm", import.meta.url)),
);

/** What the browser's engine makes of the same sound, from `FROM_SECONDS` of the song on. */
function renderInBrowser(type: EffectType, dry: readonly Float32Array[]) {
  const settings = SETTINGS[type];
  const voice = new EffectVoices(wasm).start(type, SAMPLE_RATE);
  if (["chorus", "flanger", "tremolo", "phaser"].includes(type)) voice.moveTo(settings[0]! * FROM_SECONDS);
  const wet = dry.map(({ length }) => new Float32Array(length));
  for (let at = 0; at + BLOCK_FRAMES <= wet[0]!.length; at += BLOCK_FRAMES) {
    const block = (side: Float32Array) => side.subarray(at, at + BLOCK_FRAMES);
    voice.process(settings, dry.map(block), wet.map(block));
  }
  return wet;
}

const largestDifference = (one: Float32Array, other: Float32Array, from = 0, to = one.length) => {
  let largest = 0;
  for (let at = from; at < to; at += 1) largest = Math.max(largest, Math.abs(one[at]! - other[at]!));
  return largest;
};

const loudest = (samples: Float32Array) => largestDifference(samples, new Float32Array(samples.length));

it.each(EFFECT_TYPES)(
  "sounds the same as the browser's %s",
  (type) => {
    const seconds = 0.5;
    const options = { audio, fromSeconds: FROM_SECONDS, seconds };
    const dry = renderSong(withDevices(), options);
    const wet = renderSong(withDevices(device(type)), options);
    const expected = renderInBrowser(type, dry);
    const end = Math.floor((seconds * SAMPLE_RATE) / BLOCK_FRAMES) * BLOCK_FRAMES;
    for (const side of [0, 1] as const) {
      expect(largestDifference(wet[side], dry[side], SETTLED, end)).toBeGreaterThan(0.01);
      expect(largestDifference(wet[side], expected[side]!, SETTLED, end)).toBeLessThan(1e-3);
    }
  },
);

it("runs devices in their order, before the volume of their track", () => {
  const [distorted, crushed] = [device("distortion"), device("bitcrusher", undefined, 2)];
  const [one] = renderSong(withDevices(distorted, crushed), { audio });
  const [other] = renderSong(withDevices(crushed, distorted), { audio });
  expect(largestDifference(one, other)).toBeGreaterThan(0.01);

  const quiet = withDevices(distorted, crushed);
  const [half] = renderSong(
    { ...quiet, tracks: [{ ...quiet.tracks[0]!, gain: Math.SQRT2 / 2 }] },
    { audio },
  );
  expect(largestDifference(one.map((sample) => sample / 2), half)).toBeLessThan(1e-6);
});

it("runs devices of a group and of the whole mix, before their volume, and leaves the clicks alone", () => {
  const devices = [device("distortion")];
  const [onTrack] = renderSong(withDevices(...devices), { audio });
  const half = onTrack.map((sample) => sample / 2);

  const [onGroup] = renderSong(
    score({ tracks: [track({ group: 0 })], groups: [bus({ gain: 0.5, devices })] }),
    { audio },
  );
  expect(largestDifference(onGroup, half)).toBeLessThan(1e-3);
  const [onMix] = renderSong(score({ masterDevices: devices, masterGain: 0.5 }), { audio });
  expect(largestDifference(onMix, half)).toBeLessThan(1e-3);

  const clicks = { regions: [], isMetronomeOn: true, clicks: [{ atSeconds: 0, isAccent: false }] };
  const [click] = renderSong(score({ ...clicks, masterDevices: devices }));
  expect(click[50]).toBeCloseTo(0.25, 5);
});

it("carries a device's sound over an edit and a stop", () => {
  const echoing = withDevices(device("flanger", [0.05, 0, 0.9, 0.5]));
  const render = (...edits: Uint8Array[]) =>
    renderOffline([
      ...audio,
      commands.setScore(echoing),
      play(),
      commands.render(0.5),
      ...edits,
      commands.render(0.1),
    ])[0].subarray(0.5 * SAMPLE_RATE);

  const untouched = render();
  const edited: EngineScore = { ...echoing, revision: 2 };
  expect(largestDifference(render(commands.setScore(edited)), untouched)).toBeLessThan(1e-6);

  // The sound has faded out 15 ms after a stop, with the limiter's delay. The echoes go on.
  const afterStop = Math.ceil(0.0155 * SAMPLE_RATE);
  expect(loudest(render(commands.stop()).subarray(afterStop, afterStop + 100))).toBeGreaterThan(0.01);
});

it("puts a moving device at its place in the song each time a cycle starts over", () => {
  const cycle = { startSeconds: 0.5, endSeconds: 0.8 };
  // Turns 0.3 times in one pass, so without this every pass would sound different.
  const song = { ...withDevices(device("tremolo", [1, 1, 0])), cycle };
  const steady = setUp(new Float32Array(SAMPLE_RATE).fill(0.4));
  const [left] = renderSong(song, { audio: steady, fromSeconds: 0.5, seconds: 0.9 });
  const pass = 0.3 * SAMPLE_RATE;
  // Late in the pass, when the jump has been smoothed out.
  for (const at of [0.5 * pass, 0.95 * pass]) {
    expect(left[at + pass]).toBeCloseTo(left[at]!, 3);
    expect(left[at + 2 * pass]).toBeCloseTo(left[at]!, 3);
  }
  expect(Math.abs(left[0.95 * pass]! - left[0.5 * pass]!)).toBeGreaterThan(0.01);
});

/** What `record-devices` in the app recorded from the browser's engine. */
interface Recording {
  secondsPerBeat: number;
  /** How long each device ran before the input began. */
  leadFrames: number;
  input: string[];
  devices: { type: EngineDevice["type"]; settings: number[]; output: string[] }[];
  /** Its tail is random noise, so this is only how loud it is over time, after a click. */
  reverb: { settings: number[]; levelFrames: number; levels: number[] };
}

const recording: Recording = JSON.parse(
  fs.readFileSync(new URL("browser-devices.json", import.meta.url), "utf8"),
);
const samplesOf = (base64: string) => new Float32Array(Uint8Array.from(Buffer.from(base64, "base64")).buffer);

it.each(recording.devices)("sounds the same as the $type recorded in the browser", (recorded) => {
  const { secondsPerBeat, leadFrames, input } = recording;
  const sides = input.map(samplesOf);
  const frames = sides[0]!.length;
  // A compressor takes a while to settle, so it has to run for as long as in the recording.
  const wait = leadFrames - (START_FRAMES - 0.005 * SAMPLE_RATE);
  const regions = [region({ startSeconds: wait / SAMPLE_RATE })];
  const song = { ...withDevices({ id: 1, ...recorded }), secondsPerBeat, regions };
  const rendered = renderSong(song, { audio: setUp(sides), seconds: (frames + wait) / SAMPLE_RATE });
  const wet = rendered.map((side) => side.subarray(wait));
  for (const side of [0, 1]) {
    expect(largestDifference(wet[side]!, sides[side]!)).toBeGreaterThan(0.02);
    expect(largestDifference(wet[side]!, samplesOf(recorded.output[side]!))).toBeLessThan(1e-5);
  }
});

describe("the reverb", () => {
  const { settings, levelFrames, levels } = recording.reverb;
  const reverb = (changes: Partial<EngineDevice> = {}) =>
    withDevices({ id: 1, type: "reverb", settings, ...changes });
  const level = (samples: Float32Array) =>
    Math.sqrt(samples.reduce((sum, sample) => sum + sample ** 2, 0) / samples.length);
  /** The first samples of a clip fade in, so the click comes a little later. */
  const CLICK_AT = 480;
  const click = setUp(Float32Array.from({ length: SAMPLE_RATE }, (_, frame) => (frame === CLICK_AT ? 1 : 0)));

  it("is as loud as the browser's all the way", () => {
    const sides = renderSong(reverb(), { audio: click, seconds: 0.7 });
    for (const side of sides) {
      for (const [index, expected] of levels.entries()) {
        const at = CLICK_AT + index * levelFrames;
        const ratio = (level(side.subarray(at, at + levelFrames)) + 1e-6) / (expected + 1e-6);
        expect(Math.abs(ratio - 1)).toBeLessThan(0.2);
      }
    }
    expect(largestDifference(...sides)).toBeGreaterThan(1e-3);
  });

  it("answers any sound with the tail of each of its samples", () => {
    const [tail] = renderSong(reverb(), { audio: click, seconds: 0.7 });
    const at = [480, 481, 700, 1503, 9000];
    const clicks = Float32Array.from({ length: SAMPLE_RATE }, (_, frame) => (at.includes(frame) ? 0.5 : 0));
    const [left] = renderSong(reverb(), { audio: setUp(clicks), seconds: 0.7 });
    const expected = left.map((_, frame) =>
      at.reduce((sum, start) => sum + 0.5 * (tail[frame - start + CLICK_AT] ?? 0), 0),
    );
    expect(largestDifference(left, expected, CLICK_AT)).toBeLessThan(1e-5);
  });

  it("keeps ringing through an edit, also with another tail", () => {
    const ring = (edited: EngineScore) =>
      renderOffline([
        ...click,
        commands.setScore(reverb()),
        play(),
        commands.render(0.15),
        commands.setScore({ ...edited, revision: 2 }),
        commands.render(0.2),
      ])[0].subarray(0.15 * SAMPLE_RATE);
    const untouched = ring(reverb());
    expect(level(untouched)).toBeGreaterThan(1e-4);
    expect(largestDifference(ring({ ...reverb(), masterGain: 1 }), untouched)).toBeLessThan(1e-6);
    const longer = ring(reverb({ settings: [2, 0.03, 1] }));
    expect(level(longer.subarray(0.05 * SAMPLE_RATE))).toBeGreaterThan(1e-4);
    const shorter = ring(reverb({ settings: [0.3, 0.03, 1] }));
    expect(level(shorter.subarray(0, 0.05 * SAMPLE_RATE))).toBeGreaterThan(1e-4);
  });
});

it("keeps the echoes of a delay when its time or the tempo changes", () => {
  const pulse = Float32Array.from({ length: SAMPLE_RATE }, (_, frame) => (frame >= 480 && frame < 960 ? 0.5 : 0));
  const echoing = (beats: number) => ({
    ...withDevices({ id: 1, type: "delay" as const, settings: [beats, 0, 1] }),
    regions: [region({ durationSeconds: 0.1 })],
  });
  /** Where the pulse of 10 ms comes back, from the first beat on. */
  const echoAt = (edited: EngineScore) => {
    const [left] = renderOffline([
      ...setUp(pulse),
      commands.setScore(echoing(0.5)),
      play(),
      commands.render(0.1),
      commands.setScore({ ...edited, revision: 2 }),
      commands.render(0.5),
    ]);
    return (left.findIndex((sample) => sample > 0.4) - START_FRAMES) / SAMPLE_RATE;
  };
  expect(echoAt(echoing(0.5))).toBeCloseTo(0.26, 2);
  expect(echoAt(echoing(0.4))).toBeCloseTo(0.21, 2);
  expect(echoAt(echoing(0.75))).toBeCloseTo(0.385, 2);
  expect(echoAt({ ...echoing(0.5), secondsPerBeat: 0.4 })).toBeCloseTo(0.21, 2);
});

describe("shared effects", () => {
  const [dry] = renderSong(withDevices(), { audio });
  const times = (gain: number) => dry.map((sample) => sample * gain);
  const upsideDown = -Math.SQRT2;

  it("get the sound of a track after its fader, on top of what the track plays", () => {
    const song = score({
      tracks: [track({ gain: Math.SQRT2 / 2, sends: [{ effect: 1, gain: 0.5, holdBackSeconds: 0 }] })],
      effects: [bus(), bus({ gain: 0.8 })],
    });
    expect(largestDifference(renderSong(song, { audio })[0], times(0.5 + 0.5 * 0.5 * 0.8))).toBeLessThan(1e-6);
  });

  it("get the sound of a group after its fader, and run their own devices", () => {
    const devices = [device("distortion")];
    const [distorted] = renderSong(withDevices(...devices), { audio });
    const song = score({
      tracks: [track({ group: 0, gain: 2 * Math.SQRT2 })],
      groups: [bus({ gain: 0.5, sends: [{ effect: 0, gain: 1, holdBackSeconds: 0 }] })],
      effects: [bus({ gain: 0.5, devices })],
    });
    const expected = dry.map((sample, frame) => sample + distorted[frame]! / 2);
    expect(largestDifference(renderSong(song, { audio })[0], expected)).toBeLessThan(1e-3);
  });

  it("let what plays into them, and the rest of the mix, wait for late devices", () => {
    const limiter = device("limiter", [0, 0, 0.2]);
    const wait = effectLatencyFrames("limiter", SAMPLE_RATE) / SAMPLE_RATE;
    // The late track and the second one cancel out, both in the mix and in the effect.
    const song = (sendWait: number) =>
      score({
        latencySeconds: 2 * wait,
        regions: [region(), region({ track: 1 })],
        tracks: [
          track({ devices: [limiter], holdBackSeconds: wait, sends: [{ effect: 0, gain: 1, holdBackSeconds: 0 }] }),
          track({
            gain: upsideDown,
            holdBackSeconds: 2 * wait,
            sends: [{ effect: 0, gain: 1, holdBackSeconds: sendWait }],
          }),
        ],
        effects: [bus({ devices: [limiter] })],
      });
    expect(loudest(renderSong(song(wait), { audio })[0])).toBeLessThan(1e-4);
    expect(loudest(renderSong(song(0), { audio })[0])).toBeGreaterThan(0.1);
  });

  it("ring on when a send ends", () => {
    const echoing = (gain: number, revision: number) =>
      score({
        revision,
        regions: [region({ durationSeconds: 0.1 })],
        tracks: [track({ sends: gain ? [{ effect: 0, gain, holdBackSeconds: 0 }] : [] })],
        effects: [bus({ devices: [{ id: 1, type: "delay", settings: [0.5, 0, 1] }] })],
      });
    const [left] = renderOffline([
      ...audio,
      commands.setScore(echoing(1, 1)),
      play(),
      commands.render(0.2),
      commands.setScore(echoing(0, 2)),
      commands.render(0.3),
    ]);
    // The echo of the first 100 ms comes a quarter of a second later.
    expect(loudest(left.subarray(0.3 * SAMPLE_RATE))).toBeGreaterThan(0.1);
  });

  it("stop the engine when a send names one that isn't there", () => {
    const song = score({ tracks: [track({ sends: [{ effect: 0, gain: 1, holdBackSeconds: 0 }] })] });
    expect(() => renderSong(song, { audio })).toThrow("no such effect");
  });
});

describe("devices that look ahead", () => {
  const latencyFrames = effectLatencyFrames("limiter", SAMPLE_RATE);
  const latencySeconds = latencyFrames / SAMPLE_RATE;
  /** Leaves quiet sound as it is, only later. */
  const limiter = device("limiter", [0, 0, 0.2]);
  const upsideDown = { gain: -Math.SQRT2 };
  const regions = [region(), region({ track: 1 })];

  it("stay in time with a track that waits", () => {
    const song = (holdBackSeconds: number) =>
      score({
        latencySeconds,
        regions,
        tracks: [track({ devices: [limiter] }), track({ ...upsideDown, holdBackSeconds })],
      });
    // One track is the other upside down, so in time with each other they are silent.
    expect(loudest(renderSong(song(latencySeconds), { audio })[0])).toBeLessThan(1e-4);
    expect(loudest(renderSong(song(0), { audio })[0])).toBeGreaterThan(0.1);
  });

  it("stay in time with a group that waits", () => {
    const song = score({
      latencySeconds,
      regions,
      tracks: [track({ devices: [limiter] }), track({ ...upsideDown, group: 0 })],
      groups: [bus({ holdBackSeconds: latencySeconds })],
    });
    expect(loudest(renderSong(song, { audio })[0])).toBeLessThan(1e-4);
  });

  it("make the clicks wait too, also the ones of the count-in", () => {
    const click = [{ atSeconds: 0, isAccent: false }];
    const song = score({ regions: [], latencySeconds, isMetronomeOn: true, clicks: click });
    const countIn = { id: 1, fromSeconds: 0, countInSeconds: 0.25, countInClicks: click };
    const [left] = renderOffline([
      ...audio,
      commands.setScore(song),
      commands.play(countIn),
      commands.render(1),
    ]);
    const first = left.findIndex((sample) => sample > 0.1);
    expect(first).toBe(START_FRAMES + latencyFrames);
    const second = first + 0.25 * SAMPLE_RATE;
    expect(left[second - 1]).toBeCloseTo(0);
    expect(left[second]).toBeCloseTo(0.25);
  });

  it("can be added and taken away without a gap", () => {
    const steady = setUp(new Float32Array(SAMPLE_RATE).fill(0.4));
    const limited = { ...withDevices(limiter), latencySeconds };
    const [left] = renderOffline([
      ...steady,
      commands.setScore(withDevices()),
      play(),
      commands.render(0.3),
      commands.setScore({ ...limited, revision: 2 }),
      commands.render(0.1),
      commands.setScore({ ...withDevices(), revision: 3 }),
      commands.render(0.1),
    ]);
    for (const sample of left.subarray(0.1 * SAMPLE_RATE)) expect(sample).toBeCloseTo(0.4, 3);
  });

  it("are heard to the end of the song", () => {
    const song = { ...withDevices(limiter), latencySeconds, endSeconds: 0.5 };
    const [left] = renderSong(song, { audio: setUp(new Float32Array(SAMPLE_RATE).fill(0.4)) });
    expect(left[0.5 * SAMPLE_RATE + latencyFrames - 200]).toBeCloseTo(0.4, 3);
  });

  it("move the position by as much", async () => {
    const engine = startLiveEngine();
    engine.send(...audio, commands.setScore(withDevices()), play());
    const before = await engine.status(({ position }) => position.isPlaying);
    engine.send(commands.setScore({ ...withDevices(limiter), latencySeconds: 0.05, revision: 2 }));
    const after = await engine.status(({ position }) => position.revision === 2);
    expect(after.position.startsAtMs - before.position.startsAtMs).toBeCloseTo(50, -1);
    await engine.close();
  });
});

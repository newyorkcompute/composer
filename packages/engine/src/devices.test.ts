import fs from "node:fs";
import {
  BLOCK_FRAMES,
  EffectVoices,
  effectLatencyFrames,
  EFFECT_TYPES,
  type EffectType,
} from "@composer/effects/effect-voices";
import { expect, it } from "vitest";

import type { EngineDevice, EngineScore } from "./score";
import {
  commands,
  play,
  renderOffline,
  renderSong,
  SAMPLE_RATE,
  score,
  setUp,
} from "./test-engine";

const SETTINGS: Partial<Record<EffectType, readonly number[]>> = {
  distortion: [24, 5000, 1],
  saturator: [9, 0.3, 1],
  chorus: [0.8, 0.4, 0.4],
  flanger: [0.25, 0.7, 0.5, 0.5],
  tremolo: [4, 0.6, 0.5],
  phaser: [0.4, 0.7, 0.3, 0.5],
  bitcrusher: [6, 8000, 1],
};

const device = (type: EffectType, settings = SETTINGS[type]!, id = 1): EngineDevice => ({
  id,
  type,
  settings,
});

/** A song of one track with devices on it. */
const withDevices = (...devices: EngineDevice[]) =>
  score({ tracks: [{ gain: Math.SQRT2, pan: 0, group: null, devices }] });

const wave = Float32Array.from({ length: 2 * SAMPLE_RATE }, (_, index) => 0.4 * Math.sin(index / 30));
const audio = setUp(wave);
const FROM_SECONDS = 0.25;
/** Until then, a device that moves by itself is still on its way to its place in the song. */
const SETTLED = 0.3 * SAMPLE_RATE;

const wasm = new WebAssembly.Module(
  fs.readFileSync(new URL("../../effects/src/effects.wasm", import.meta.url)),
);

/** What the browser's engine makes of the same sound, from `FROM_SECONDS` of the song on. */
function renderInBrowser({ type, settings }: EngineDevice, dry: readonly Float32Array[]) {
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

it.each(EFFECT_TYPES.filter((type) => effectLatencyFrames(type, SAMPLE_RATE) === 0))(
  "sounds the same as the browser's %s",
  (type) => {
    const seconds = 0.5;
    const options = { audio, fromSeconds: FROM_SECONDS, seconds };
    const dry = renderSong(withDevices(), options);
    const wet = renderSong(withDevices(device(type)), options);
    const expected = renderInBrowser(device(type), dry);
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

  const track = { gain: Math.SQRT2, pan: 0, group: 0, devices: [] };
  const [onGroup] = renderSong(score({ tracks: [track], groups: [{ gain: 0.5, devices }] }), { audio });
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
  const loudest = (samples: Float32Array) => largestDifference(samples, new Float32Array(samples.length));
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

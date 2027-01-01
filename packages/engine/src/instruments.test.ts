import fs from "node:fs";
import { describe, expect, it } from "vitest";

import type { EngineNote, EnginePatch, EngineSample, EngineScore } from "./score";
import {
  commands,
  play,
  renderOffline,
  renderSong,
  SAMPLE_RATE,
  score,
  setUp,
  START_FRAMES,
  track,
} from "./test-engine";

interface Recording {
  notes: { pitch: number; velocity: number; start: number; end: number }[];
  synths: { id: string; patch: EnginePatch; output: string }[];
  recording: {
    sampleRate: number;
    playbackRate: number;
    level: number;
    start: number;
    audio: string;
    output: string;
  };
}

/** From the browser's engine. See the README for how to make it. */
const browser: Recording = JSON.parse(
  fs.readFileSync(new URL("browser-instruments.json", import.meta.url), "utf8"),
);
const samplesOf = (base64: string) =>
  new Float32Array(new Uint8Array(Buffer.from(base64, "base64")).buffer);

const INSTRUMENT_ID = 1;
const RECORDING_ID = 7;
/** Low enough that the limiter leaves it alone. */
const GAIN = 0.1;

const note = (startFrame: number, endFrame: number, pitch = 60, velocity = 1): EngineNote => ({
  track: 0,
  startSeconds: startFrame / SAMPLE_RATE,
  durationSeconds: (endFrame - startFrame) / SAMPLE_RATE,
  pitch,
  velocity,
});

const song = (notes: EngineNote[], changes: Partial<EngineScore> = {}): EngineScore =>
  score({
    regions: [],
    tracks: [track({ gain: GAIN * Math.SQRT2, instrumentId: INSTRUMENT_ID })],
    notes,
    ...changes,
  });

const withSynth = (patch: EnginePatch) => [...setUp(), commands.addSynth(INSTRUMENT_ID, patch)];

/** A sampler for middle C, or for what the changes say. */
const withSamples = (audio: Float32Array, ...changes: Partial<EngineSample>[]) => [
  ...setUp(),
  ...commands.addAudio(RECORDING_ID, { sides: [audio] }),
  commands.addSampler(INSTRUMENT_ID),
  ...changes.map((change) =>
    commands.addSample(INSTRUMENT_ID, {
      audioId: RECORDING_ID,
      pitch: 60,
      playbackRate: 1,
      level: 1,
      ...change,
    }),
  ),
];

/** What the instrument puts out, before the volume of its track. */
const listen = (audio: Uint8Array[], notes: EngineNote[], seconds: number) =>
  renderSong(song(notes), { audio, seconds })[0].map((sample) => sample / GAIN);

function largestDifference(one: Float32Array, other: Float32Array): number {
  return one.reduce((most, sample, index) => Math.max(most, Math.abs(sample - other[index]!)), 0);
}

describe("next to a recording of the browser's engine", () => {
  it.each(browser.synths.map(({ id, ...synth }) => [id, synth] as const))(
    "the %s sounds the same",
    (_, { patch, output }) => {
      const expected = samplesOf(output);
      const notes = browser.notes.map(({ start, end, pitch, velocity }) =>
        note(start, end, pitch, velocity),
      );
      const actual = listen(withSynth(patch), notes, expected.length / SAMPLE_RATE);
      expect(largestDifference(expected, new Float32Array(expected.length))).toBeGreaterThan(0.1);
      expect(largestDifference(actual, expected)).toBeLessThan(5e-5 * patch.level);
    },
  );

  it("a recording at another speed sounds the same", () => {
    const { recording } = browser;
    const { level, start } = recording;
    const playbackRate = (recording.playbackRate * recording.sampleRate) / SAMPLE_RATE;
    const expected = samplesOf(recording.output);
    const audio = withSamples(samplesOf(recording.audio), { playbackRate, level });
    const actual = listen(audio, [note(start, start + 100)], expected.length / SAMPLE_RATE);
    expect(largestDifference(actual, expected)).toBeLessThan(1e-5);
  });
});

describe("samplers", () => {
  const steady = new Float32Array(SAMPLE_RATE).fill(0.5);

  it("pick the recording for the pitch and the touch, and stay silent without one", () => {
    const audio = withSamples(
      steady,
      { maxVelocity: 0.5, level: 0.25 },
      { minVelocity: 0.5, level: 0.5 },
    );
    const notes = [
      note(0, 1000, 60, 0.4),
      note(2000, 3000, 60, 0.5),
      note(4000, 5000, 61),
    ];
    const left = listen(audio, notes, 0.1);
    expect(left[1900]).toBeCloseTo(0.5 * 0.25 * 0.4);
    // Both ring on without a release.
    expect(left[3900]).toBeCloseTo(0.5 * (0.25 * 0.4 + 0.5 * 0.5));
    expect(left[4700]).toBeCloseTo(left[3900]!);
  });

  it("keep the two sides of a stereo recording apart", () => {
    const sides = [new Float32Array(4800).fill(0.5), new Float32Array(4800).fill(-0.25)];
    const audio = [
      ...setUp(),
      ...commands.addAudio(RECORDING_ID, { sides }),
      commands.addSampler(INSTRUMENT_ID),
      commands.addSample(INSTRUMENT_ID, {
        audioId: RECORDING_ID,
        pitch: 60,
        playbackRate: 1,
        level: 1,
      }),
    ];
    const [left, right] = renderSong(song([note(0, 4800)]), { seconds: 0.1, audio });
    expect(left[1000]).toBeGreaterThan(0.01);
    expect(right[1000]! / left[1000]!).toBeCloseTo(-0.5, 3);
  });

  it("fade once the note ends, if they have a release", () => {
    const left = listen(withSamples(steady, { releaseSeconds: 0.01 }), [note(0, 4800)], 0.25);
    expect(left[4800]).toBeCloseTo(0.5);
    expect(left[4800 + 480]).toBeCloseTo(0.5 / Math.E, 3);
    expect(left[4800 + 7 * 480]).toBe(0);
  });

  it("take turns where several fit, and leave out those for another touch", () => {
    const sounds = withSamples(
      steady.slice(0, 1000),
      { level: 0.8, maxVelocity: 0.5 },
      { level: 0.2, minVelocity: 0.5 },
      { level: 0.4, minVelocity: 0.5 },
    );
    const notes = [0, 2000, 4000].map((start) => note(start, start + 100));
    const left = listen(sounds, notes, 0.2);
    expect([500, 2500, 4500].map((frame) => left[frame]! / 0.5)).toEqual([0.2, 0.4, 0.2].map((level) => expect.closeTo(level, 4)));
  });

  it("cut off the sounding ones of their choke group", () => {
    const left = listen(
      withSamples(steady, { chokeGroup: 1 }, { pitch: 61, level: 0.5, chokeGroup: 1 }, { pitch: 62, level: 0.5 }),
      [note(0, 100), note(1000, 1100, 62), note(4800, 4900, 61)],
      0.5,
    );
    expect(left[4700]).toBeCloseTo(0.75);
    expect(left[20_000]).toBeCloseTo(0.5);
  });

  it("let the oldest of too many notes give way", () => {
    const notes = Array.from({ length: 33 }, (_, index) => note(index * 100, 40_000));
    const left = listen(withSamples(steady, { level: 0.2 }), notes, 0.5);
    expect(left[3150]).toBeCloseTo(3.2);
    // The first one has faded away, and the last one is there.
    expect(left[20_000]).toBeCloseTo(3.2);
  });

  it("take recordings while they play", () => {
    const [left] = renderOffline([
      ...withSamples(steady),
      commands.setScore(song([note(0, 9000), note(SAMPLE_RATE / 2, SAMPLE_RATE)])),
      play(),
      commands.render(0.25),
      commands.addSample(INSTRUMENT_ID, { audioId: RECORDING_ID, pitch: 60, playbackRate: 1, level: 1 }),
      commands.render(0.5),
    ]);
    expect(left[SAMPLE_RATE / 2]).toBe(0);
    expect(left[START_FRAMES + SAMPLE_RATE / 2 + 100]).toBeCloseTo(0.5 * GAIN);
  });
});

describe("notes of an instrument", () => {
  const steady = new Float32Array(4 * SAMPLE_RATE).fill(0.5);
  const audio = withSamples(steady, { releaseSeconds: 0.01 });
  const half = SAMPLE_RATE / 2;
  const both = [note(0, 3 * SAMPLE_RATE), note(100, 3 * SAMPLE_RATE)];

  /** The level at the end, half a second after a change. */
  function after(change: Uint8Array, sounds = audio): number {
    const [left] = renderOffline([
      ...sounds,
      commands.setScore(song(both)),
      play(),
      commands.render(0.5),
      change,
      commands.render(0.5),
    ]);
    expect(left[half - 1]).toBeCloseTo(GAIN);
    return left.at(-1)! / GAIN;
  }

  it("sound together, and end one by one when an edit removes them", () => {
    expect(after(commands.setScore(song(both)))).toBeCloseTo(1);
    expect(after(commands.setScore(song([both[0]!])))).toBeCloseTo(0.5);
    expect(after(commands.setScore(song([])))).toBe(0);
  });

  it("go silent when playback stops, even those that ring on", () => {
    const ringing = withSamples(steady, {});
    expect(after(commands.setScore(song([])), ringing)).toBeCloseTo(1);
    expect(after(commands.stop(), ringing)).toBe(0);
  });
});

it("an instrument plays notes by hand next to the song's", () => {
  const steady = withSamples(new Float32Array(4 * SAMPLE_RATE).fill(0.5), { releaseSeconds: 0.01 });
  const [left] = renderOffline([
    ...steady,
    commands.setScore(song([note(0, SAMPLE_RATE)])),
    commands.noteOn(INSTRUMENT_ID, 60, 1),
    play(),
    commands.render(0.5),
    commands.noteOff(INSTRUMENT_ID, 60),
    commands.render(0.25),
    commands.stop(),
    commands.render(0.25),
  ]);
  expect(left[SAMPLE_RATE / 2]).toBeCloseTo(GAIN);
  expect(left[0.7 * SAMPLE_RATE]).toBeCloseTo(GAIN / 2);
  expect(left.at(-1)).toBe(0);
});

it.each([
  ["an instrument it doesn't have", [commands.setScore(song([]))], "unknown instrument"],
  [
    "a sample for a synth",
    [
      commands.addSynth(INSTRUMENT_ID, browser.synths[0]!.patch),
      commands.addSample(INSTRUMENT_ID, { audioId: 1, pitch: 60, playbackRate: 1, level: 1 }),
    ],
    "not a sampler",
  ],
])("the engine refuses %s", (_, messages, problem) => {
  expect(() => renderOffline([...setUp(), ...messages])).toThrow(problem);
});

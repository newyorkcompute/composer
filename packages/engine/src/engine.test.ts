import { afterEach, describe, expect, it } from "vitest";

import {
  bus,
  CLICK_ID,
  commands,
  countingAudio,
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

const FADE_FRAMES = 0.003 * SAMPLE_RATE;
const tone = countingAudio();
const frames = (seconds: number) => Math.round(seconds * SAMPLE_RATE);

function expectSamples(actual: Float32Array, expected: Float32Array): void {
  expect(actual.length).toBe(expected.length);
  const furthest = actual.reduce(
    (worst, sample, index) => Math.max(worst, Math.abs(sample - expected[index]!)),
    0,
  );
  expect(furthest).toBeLessThan(1e-6);
}

describe("clips", () => {
  it("plays a clip sample for sample, then silence", () => {
    const [left, right] = renderSong(score());
    expectSamples(left.subarray(0, SAMPLE_RATE), tone);
    expectSamples(right, left);
    expectSamples(left.subarray(SAMPLE_RATE), new Float32Array(SAMPLE_RATE / 2));
  });

  it("keeps the two sides of a stereo clip apart", () => {
    const silence = new Float32Array(SAMPLE_RATE);
    const [left, right] = renderSong(score(), { audio: setUp([silence, tone]) });
    expectSamples(left.subarray(0, SAMPLE_RATE), silence);
    expectSamples(right.subarray(0, SAMPLE_RATE), tone);
  });

  it("starts in the middle of a clip", () => {
    const [left] = renderSong(score(), { fromSeconds: 0.25, seconds: 0.5 });
    expectSamples(left, tone.subarray(frames(0.25), frames(0.75)));
  });

  it("fades a cut in just before it, and out as it ends", () => {
    const steady = new Float32Array(SAMPLE_RATE).fill(0.5);
    const cut = region({ startSeconds: 0.5, offsetSeconds: 0.25, durationSeconds: 0.25 });
    const [left] = renderSong(score({ regions: [cut] }), { audio: setUp(steady) });
    const start = frames(0.5);
    const end = frames(0.75);
    expect(left[start - FADE_FRAMES - 1]).toBe(0);
    expect(left[start - FADE_FRAMES / 2]).toBeCloseTo(0.25, 5);
    expect(left[start]).toBeCloseTo(0.5, 5);
    expect(left[end - FADE_FRAMES]).toBeCloseTo(0.5, 5);
    expect(left[end - FADE_FRAMES / 2]).toBeCloseTo(0.25, 5);
    expect(left[end]).toBe(0);
  });

  it("fades a reversed cut out after it, where the attack is", () => {
    const steady = new Float32Array(SAMPLE_RATE).fill(0.5);
    const cut = region({ offsetSeconds: 0.25, durationSeconds: 0.25, isReversed: true });
    const [left] = renderSong(score({ regions: [cut] }), { audio: setUp(steady) });
    expect(left[frames(0.25) - 1]).toBeCloseTo(0.5, 5);
    expect(left[frames(0.25) + FADE_FRAMES / 2]).toBeCloseTo(0.25, 5);
  });

  it("follows a clip's gain and fades, also from the middle", () => {
    const steady = new Float32Array(SAMPLE_RATE).fill(0.5);
    const faded = region({ initialGain: 0, points: [{ atSeconds: 0.5, gain: 1 }, { atSeconds: 1, gain: 0.5 }] });
    const audio = setUp(steady);
    const [left] = renderSong(score({ regions: [faded] }), { audio });
    expect(left[frames(0.25)]).toBeCloseTo(0.25, 4);
    expect(left[frames(0.5)]).toBeCloseTo(0.5, 4);
    expect(left[frames(0.75)]).toBeCloseTo(0.375, 4);
    const [later] = renderSong(score({ regions: [faded] }), { audio, fromSeconds: 0.25 });
    expect(later[0]).toBeCloseTo(0.25, 4);
  });
});

describe("the mix", () => {
  it.each([
    [-1, 0.25, 0],
    [0, 0.25 / Math.SQRT2, 0.25 / Math.SQRT2],
    [1, 0, 0.25],
  ])("pans a sound that is the same on both sides to %d", (pan, left, right) => {
    const steady = new Float32Array(SAMPLE_RATE).fill(0.25);
    const sides = renderSong(score({ tracks: [track({ gain: 1, pan })] }), {
      audio: setUp(steady),
      seconds: 0.5,
    });
    expect(sides[0][1000]).toBeCloseTo(left, 5);
    expect(sides[1][1000]).toBeCloseTo(right, 5);
  });

  it("applies the volume of the track, its group and the whole mix", () => {
    const steady = new Float32Array(SAMPLE_RATE).fill(0.5);
    const song = score({
      masterGain: 0.5,
      groups: [1, 0.5].map((gain) => bus({ gain })),
      tracks: [track({ gain: 0.5 * Math.SQRT2, group: 1 })],
    });
    const [left] = renderSong(song, { audio: setUp(steady), seconds: 0.5 });
    expect(left[1000]).toBeCloseTo(0.0625, 5);
  });

  it("keeps a loud mix below the ceiling", () => {
    const loud = Float32Array.from({ length: SAMPLE_RATE }, (_, index) => Math.sin(index / 20));
    const song = score({ regions: [region(), region(), region()] });
    const [left] = renderSong(song, { audio: setUp(loud) });
    const peak = left.reduce((highest, sample) => Math.max(highest, Math.abs(sample)), 0);
    expect(peak).toBeGreaterThan(0.9);
    expect(peak).toBeLessThanOrEqual(10 ** (-0.3 / 20) + 1e-6);
  });
});

describe("cycles and clicks", () => {
  it("repeats a cycle without drifting", () => {
    const cycle = { startSeconds: 0.25, endSeconds: 0.35 };
    const [left] = renderSong(score({ cycle }), { fromSeconds: 0.25, seconds: 1 });
    for (const pass of [0, 1, 7]) {
      const middle = frames(pass * 0.1 + 0.05);
      expect(left[middle]).toBeCloseTo(tone[frames(0.3)]!, 5);
    }
  });

  it("starts at the cycle when asked to play outside it", () => {
    const cycle = { startSeconds: 0.5, endSeconds: 1 };
    const [left] = renderSong(score({ cycle }), { fromSeconds: 0.1, seconds: 0.4 });
    expectSamples(left, tone.subarray(frames(0.5), frames(0.9)));
  });

  it("counts in before the song, and clicks through it only when asked", () => {
    const clicks = [{ atSeconds: 0.5, isAccent: false }];
    const render = (isMetronomeOn: boolean) =>
      renderOffline([
        ...setUp(),
        commands.setScore(score({ regions: [], clicks, isMetronomeOn })),
        commands.play({
          id: 1,
          fromSeconds: 0,
          countInSeconds: 1,
          countInClicks: [{ atSeconds: 0, isAccent: true }],
        }),
        commands.render(2),
      ])[0].subarray(START_FRAMES);
    const [on, off] = [render(true), render(false)];
    expect([on[0], on[frames(0.5)], on[frames(1.5)]]).toEqual([0.25, 0, 0.25]);
    expect([off[0], off[frames(1.5)]]).toEqual([0.25, 0]);
  });
});

describe("changes while playing", () => {
  const steady = new Float32Array(4 * SAMPLE_RATE).fill(0.5);
  const long = region({ durationSeconds: 4 });

  it("moves to a new volume without a jump", () => {
    const quiet = score({ regions: [long], masterGain: 0 });
    const [left] = renderOffline([
      ...setUp(steady),
      commands.setScore(score({ regions: [long] })),
      play(),
      commands.render(0.5),
      commands.setScore(quiet),
      commands.render(0.5),
    ]);
    const jumps = left
      .subarray(START_FRAMES + 1)
      .map((sample, index) => Math.abs(sample - left[START_FRAMES + index]!));
    expect(Math.max(...jumps)).toBeLessThan(0.002);
    expect(left[frames(0.4)]).toBeCloseTo(0.5, 5);
    expect(left.at(-1)).toBe(0);
  });

  it("plays on without a gap when the score changes elsewhere", () => {
    const [left] = renderOffline([
      ...setUp(),
      commands.setScore(score()),
      play(),
      commands.render(0.5),
      commands.setScore(score({ regions: [region(), region({ startSeconds: 3 })] })),
      commands.render(0.5),
    ]);
    expectSamples(left.subarray(START_FRAMES), tone.subarray(0, SAMPLE_RATE - START_FRAMES));
  });

  it("stays on the same beat in a new tempo", () => {
    // Twice as fast, so the clip that starts at beat 4 comes after 1 second instead of 2.
    const [left] = renderOffline([
      ...setUp(steady),
      commands.setScore(score({ regions: [{ ...long, startSeconds: 2 }] })),
      play(),
      commands.render(1),
      commands.setScore(
        score({ secondsPerBeat: 0.25, regions: [{ ...long, startSeconds: 1 }], endSeconds: 2 }),
      ),
      commands.render(1),
    ]);
    const heardAt = left.findIndex((sample) => sample > 0) / SAMPLE_RATE;
    expect(heardAt).toBeCloseTo(1.5, 1);
  });

  it("fades out when stopped", () => {
    const [left] = renderOffline([
      ...setUp(steady),
      commands.setScore(score({ regions: [long] })),
      play(),
      commands.render(0.5),
      commands.stop(),
      commands.render(0.1),
    ]);
    expect(left[frames(0.5)]).toBeCloseTo(0.5, 1);
    expect(left.at(-1)).toBe(0);
  });
});

describe("running live", () => {
  let engine: ReturnType<typeof startLiveEngine> | null = null;
  afterEach(() => engine?.close());

  it("plays on when another output is chosen", async () => {
    engine = startLiveEngine();
    engine.send(...setUp(tone), commands.setOutput("Headphones"), commands.setScore(score({ endSeconds: 5 })), play());
    const { position: before } = await engine.status(({ position }) => position.isPlaying);
    engine.send(commands.setOutput(null));
    const later = Date.now() + 300;
    const { position, levels } = await engine.status(({ levels }) => Date.now() > later && levels !== undefined);
    expect(position).toMatchObject({ play: before.play, startFrame: before.startFrame, isPlaying: true });
    expect(levels!.peaks[0]![0]).toBeGreaterThan(0);
  });

  it("reports the position and levels, and says when the song has ended", async () => {
    engine = startLiveEngine();
    const steady = new Float32Array(SAMPLE_RATE).fill(0.5);
    const before = Date.now();
    engine.send(...setUp(steady), commands.setScore(score({ revision: 7, endSeconds: 0.5, masterGain: 0.5 })), play(0.1));

    const { position, levels } = await engine.status(
      ({ position, levels }) => position.isPlaying && levels!.peaks[0]![0] > 0,
    );
    expect(position).toMatchObject({ play: 1, revision: 7, startFrame: frames(0.1) });
    expect(position.startsAtMs).toBeGreaterThan(before);
    expect(position.startsAtMs).toBeLessThan(Date.now() + 100);
    expect(levels!.revision).toBe(7);
    expect(levels!.peaks[0]![0]).toBeCloseTo(0.5, 3);
    // The whole mix comes last, after its own fader.
    expect(levels!.peaks).toHaveLength(2);
    expect(levels!.peaks[1]![0]).toBeCloseTo(0.25, 3);

    await engine.status(({ position: { play, isPlaying } }) => play === 1 && !isPlaying);
    expect(Date.now() - position.startsAtMs).toBeGreaterThan(350);
  });

  it("lets go of the output after a silence, but not during one in the song, and wakes to play", async () => {
    engine = startLiveEngine({ restAfterSeconds: 0.2 });
    const silence = new Float32Array(SAMPLE_RATE);
    engine.send(...setUp(silence), commands.setScore(score({ endSeconds: 1 })));
    await engine.status(({ isResting }) => isResting);

    const before = Date.now();
    engine.send(play());
    const { position } = await engine.status(({ position }) => position.isPlaying);
    expect(position.startsAtMs).toBeGreaterThan(before);
    const ended = await engine.status(({ isResting, position }) => isResting || !position.isPlaying);
    expect(ended.isResting).toBe(false);
    await engine.status(({ isResting }) => isResting);
  });

  it("ends with the app", async () => {
    engine = startLiveEngine();
    engine.send(...setUp());
    expect(await engine.close()).toBe(0);
  });

  it("stops at a message that makes no sense", async () => {
    engine = startLiveEngine();
    engine.send(...setUp(), commands.setScore(score({ regions: [region({ audioId: 99 })] })));
    expect(await engine.exitCode).toBe(1);
  });
});

it("has no use for audio after it is removed", () => {
  const messages = [...setUp(), commands.removeAudio(CLICK_ID), commands.setScore(score())];
  expect(() => renderOffline(messages)).toThrow("unknown audio");
});

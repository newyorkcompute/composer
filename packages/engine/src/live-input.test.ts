import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";

import { liveInputTestPath } from "../scripts/build-for-tests.mjs";
import { commands, score, setUp, startLiveEngine, track } from "./test-engine";

const resultSchema = z.object({
  /** How long sound waits before it is mixed, the piece it is mixed in included. */
  waitingMs: z.number(),
  breaks: z.number(),
  lastBreakSeconds: z.number(),
  left: z.number(),
  right: z.number(),
  rightFromSeconds: z.number(),
});

/** A minute of a tone at half level, from the left of two inputs, after a microphone with both. */
function hear({
  inputRate = 48_000,
  inputFrames = 128,
  outputFrames = 128,
  drift = 0,
  jitterMs = 0,
  stallMs = 0,
} = {}) {
  const options = [inputRate, inputFrames, outputFrames, drift, jitterMs, stallMs].map(String);
  const { stdout } = spawnSync(liveInputTestPath, options);
  return resultSchema.parse(JSON.parse(stdout.toString()));
}

describe("the sound of a microphone", () => {
  it("is mixed within 6 ms, without a break", () => {
    const { waitingMs, breaks } = hear();
    expect(breaks).toBe(0);
    expect(waitingMs).toBeLessThan(6);
  });

  it.each([
    { inputRate: 44_100, drift: 0.0002 },
    { inputRate: 96_000, drift: -0.0002 },
    { drift: 0.0002, jitterMs: 2 },
    { outputFrames: 512, jitterMs: 0.5 },
  ])("keeps up with another clock: %o", (device) => {
    const { waitingMs, breaks } = hear(device);
    expect(breaks).toBe(0);
    expect(waitingMs).toBeLessThan(15);
  });

  it("is back at once after a stall, and not much later than before", () => {
    const { waitingMs, lastBreakSeconds } = hear({ stallMs: 100 });
    expect(lastBreakSeconds).toBeGreaterThan(5);
    expect(lastBreakSeconds).toBeLessThan(5.2);
    expect(waitingMs).toBeLessThan(11);
  });

  it("comes from both sides if only one input of two is used", () => {
    const { left, right, rightFromSeconds } = hear();
    expect(left).toBeCloseTo(0.5, 2);
    expect(right).toBeCloseTo(0.5, 2);
    expect(rightFromSeconds).toBeLessThan(0.2);
  });
});

describe("hearing a microphone", () => {
  let engine: ReturnType<typeof startLiveEngine> | null = null;
  afterEach(() => engine?.close());

  /** Two tracks, where the second is at half volume. The tone has a level of 0.25. */
  const song = (inputTrack?: number) =>
    score({ revision: 1, regions: [], tracks: [track(), track({ gain: Math.SQRT2 / 2 })], inputTrack });
  const start = (inputTrack?: number) => {
    engine = startLiveEngine({ restAfterSeconds: 0.2 });
    engine.send(...setUp(), commands.setScore(song(inputTrack)), commands.setInput(""));
    return engine;
  };

  it("plays it through a track while the song stands still, and doesn't rest", async () => {
    const live = start(1);
    const { levels, input } = await live.status(({ levels }) => (levels?.peaks[1]?.[0] ?? 0) > 0.12);
    expect(input).toBe("heard");
    expect(levels!.peaks[0]).toEqual([0, 0]);
    expect(levels!.peaks[1]![1]).toBeCloseTo(0.125, 2);
    const later = Date.now() + 400;
    expect((await live.status(() => Date.now() > later)).isResting).toBe(false);
  });

  it("plays it straight into the mix without a track", async () => {
    const { levels } = await start().status(({ levels }) => (levels?.peaks[2]?.[0] ?? 0) > 0.24);
    expect(levels!.peaks.slice(0, 2)).toEqual([[0, 0], [0, 0]]);
  });

  it("is silent once it is closed", async () => {
    const live = start(0);
    await live.status(({ levels }) => (levels?.peaks[0]?.[0] ?? 0) > 0.2);
    live.send(commands.setInput(null));
    const { input } = await live.status(({ levels }) => levels?.peaks[0]?.[0] === 0);
    expect(input).toBeUndefined();
    await live.status(({ isResting }) => isResting);
  });
});

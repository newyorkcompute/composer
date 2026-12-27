import { describe, expect, it } from "vitest";
import { LOGO_SLICES, LogoSweep } from "./logo-motion";

const FRAME_MS = 16;
/** The middle slice is the leftmost of the C, and the last is at its right edge. */
const LEFT = Math.floor(LOGO_SLICES / 2);
const RIGHT = LOGO_SLICES - 1;

/** The light of every slice in each frame. */
function record(sweep: LogoSweep, isPlaying: boolean, ms: number, frameMs = FRAME_MS) {
  return Array.from({ length: Math.ceil(ms / frameMs) }, () => {
    sweep.advance(isPlaying, frameMs);
    return [...sweep.lights];
  });
}

const brightestFrame = (frames: number[][], slice: number) => {
  const lights = frames.map((frame) => frame[slice]!);
  return lights.indexOf(Math.max(...lights));
};

describe("LogoSweep", () => {
  it("carries the light from left to right", () => {
    const sweep = new LogoSweep();
    record(sweep, true, 3200);
    const frames = record(sweep, true, 6400);
    // One sweep, from the moment the left edge is brightest.
    const start = brightestFrame(frames.slice(0, 200), LEFT);
    const oneSweep = frames.slice(start, start + 200);
    const [between, right] = [LEFT + 4, RIGHT].map((slice) => brightestFrame(oneSweep, slice));
    expect(between).toBeGreaterThan(0);
    expect(between).toBeLessThan(right!);
  });

  it("never jumps, also when it starts, stops or misses frames", () => {
    const sweep = new LogoSweep();
    const frames = [
      [...sweep.lights],
      ...record(sweep, true, 2000),
      ...record(sweep, true, 1000, 250),
      ...record(sweep, false, 300),
      ...record(sweep, true, 1000),
      ...record(sweep, false, 1000),
    ];
    const steps = frames
      .slice(1)
      .flatMap((frame, index) => frame.map((light, slice) => Math.abs(light - frames[index]![slice]!)));
    expect(Math.max(...steps)).toBeLessThan(0.05);
  });

  it("lights every slice and reports rest after playback stops", () => {
    const sweep = new LogoSweep();
    record(sweep, true, 1000);
    expect(sweep.advance(false, FRAME_MS)).toBe(true);
    record(sweep, false, 1000);
    expect(sweep.lights).toEqual(new Array(LOGO_SLICES).fill(1));
    expect(sweep.advance(false, FRAME_MS)).toBe(false);
  });
});

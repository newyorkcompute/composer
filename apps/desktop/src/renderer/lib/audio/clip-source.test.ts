import { describe, expect, it, vi } from "vitest";
import { startPlaybackSource } from "@composer/desktop/shared/audio-clip-playback-timing";
import { ClipSource } from "./clip-source";

const SAMPLE_RATE = 1000;

/** Notes what is asked of the browser's nodes. */
function setUp() {
  const steps: Array<[string, ...number[]]> = [];
  const note = (name: string) => (...args: number[]) => void steps.push([name, ...args.map((arg) => Math.round(arg * 1e6) / 1e6)]);
  const fade = {
    connect: vi.fn(),
    disconnect: vi.fn(),
    gain: { setValueAtTime: note("set"), linearRampToValueAtTime: note("ramp") },
  };
  const source = {
    connect: () => fade,
    start: note("start"),
    stop: note("stop"),
    onended: () => undefined,
  };
  const context = {
    sampleRate: SAMPLE_RATE,
    createBufferSource: () => source,
    createGain: () => fade,
  };
  return { steps, fade, source, destination: { context } as unknown as AudioNode };
}

const buffer = { duration: 10 } as AudioBuffer;

describe("ClipSource", () => {
  it("crossfades into the uncut audio on both sides of a clip", () => {
    const { steps, destination } = setUp();
    startPlaybackSource(
      new ClipSource(buffer, destination),
      { playbackRate: 1, sourceOffsetSeconds: 2, outputDurationSeconds: 1, isReversed: false },
      5,
    );
    expect(steps).toEqual([
      ["set", 0, 4.997],
      ["ramp", 1, 5],
      ["set", 1, 5.997],
      ["ramp", 0, 6],
      ["start", 4.997, 1.997],
      ["stop", 6],
    ]);
  });

  it("plays a whole recording without fades", () => {
    const { steps, destination } = setUp();
    new ClipSource(buffer, destination).start(1, 0, 10);
    expect(steps).toEqual([
      ["set", 1, 1],
      ["set", 1, 11],
      ["start", 1, 0],
      ["stop", 11],
    ]);
  });

  it("turns back early in a part too short for both fades", () => {
    const { steps, destination } = setUp();
    const part = new ClipSource(buffer, destination);
    part.fadeIn = 4;
    part.fadeOut = 4;
    part.start(0, 1, 6);
    expect(steps.slice(0, 4)).toEqual([
      ["set", 0, 0],
      ["ramp", 0.5, 2],
      ["set", 0.5, 2],
      ["ramp", 0, 6],
    ]);
  });

  it("lets go of its nodes once it has played", () => {
    const { fade, source, destination } = setUp();
    new ClipSource(buffer, destination).start(0, 0, 1);
    source.onended();
    expect(fade.disconnect).toHaveBeenCalledOnce();
  });
});

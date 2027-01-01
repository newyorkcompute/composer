import { beforeEach, describe, expect, it, vi } from "vitest";

const connect = vi.hoisted(() => vi.fn());
vi.mock("tone", () => ({ connect }));

const recordings = vi.hoisted(() => new Map<string, object>());
vi.mock("./recorded-drums", async (original) => ({
  ...(await original<typeof import("./recorded-drums")>()),
  recordedKit: (kit: string) => recordings.get(kit),
}));

import { DrumKit } from "./drum-kit";

function fakeContext() {
  const sources: Array<ReturnType<typeof createSource>> = [];
  const levels: Array<ReturnType<typeof createLevel>> = [];
  const createSource = () => ({
    buffer: null as unknown,
    connect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    onended: () => undefined,
  });
  const createLevel = () => ({
    disconnect: vi.fn(),
    gain: { value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn() },
  });
  return {
    sources,
    levels,
    currentTime: 2,
    createBufferSource: () => (sources.push(createSource()), sources.at(-1)),
    createGain: () => (levels.push(createLevel()), levels.at(-1)),
  };
}

describe("DrumKit", () => {
  let context: ReturnType<typeof fakeContext>;
  let kit: DrumKit;

  beforeEach(() => {
    connect.mockClear();
    context = fakeContext();
    vi.stubGlobal(
      "AudioBuffer",
      class {
        copyToChannel = vi.fn();
      },
    );
    kit = new DrumKit("drum-kit", { context } as never);
  });

  it("plays hits together, each at its own velocity, without cutting any off", () => {
    kit.hit(36, 1, 0.9);
    kit.hit(38, 1, 0.5);
    kit.hit(36, 1.1, 0.7);

    const { sources, levels } = context;
    expect(sources.map((source) => source.start.mock.calls[0])).toEqual([[1], [1], [1.1]]);
    expect(levels.map(({ gain }) => gain.value)).toEqual([0.9, 0.5, 0.7]);
    expect(sources.every((source) => source.stop.mock.calls.length === 0)).toBe(true);
    expect(sources[2]!.buffer).toBe(sources[0]!.buffer);
    expect(sources[1]!.buffer).not.toBe(sources[0]!.buffer);
  });

  it("plays into its destination", () => {
    kit.hit(42, 0, 1);

    expect(context.sources[0]!.connect).toHaveBeenCalledWith(context.levels[0]);
    expect(connect).toHaveBeenCalledWith(context.levels[0], { context });
  });

  it("fades out only the hits that are still sounding", () => {
    kit.hit(36, 0, 1);
    kit.hit(46, 0, 1);
    context.sources[0]!.onended();

    kit.stop();

    expect(context.sources[0]!.stop).not.toHaveBeenCalled();
    expect(context.levels[1]!.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0, 2.01);
    expect(context.sources[1]!.stop).toHaveBeenCalledWith(2.01);
  });

  describe("with a recorded kit", () => {
    beforeEach(() => {
      recordings.clear();
      kit = new DrumKit("rock-kit", { context } as never);
    });

    it("stays silent until the kit is loaded", () => {
      kit.hit(36, 0, 1);
      expect(context.sources).toHaveLength(0);
    });

    it("plays two recordings of a drum in turn, and borrows the clap", () => {
      recordings.set("rock-kit", { name: "rock" }).set("808-kit", { name: "808" });
      for (const pitch of [38, 38, 38, 39]) kit.hit(pitch, 0, 1);
      const offsets = context.sources.map(({ start }) => start.mock.calls[0]![1]);
      expect(offsets[1]).toBeCloseTo(offsets[0] + 1.12);
      expect(offsets[2]).toBe(offsets[0]);
      expect(context.sources.map(({ buffer }) => buffer)).toMatchObject([
        { name: "rock" },
        { name: "rock" },
        { name: "rock" },
        { name: "808" },
      ]);
    });

    it("closes a ringing hi-hat with the next hit of it, and nothing else", () => {
      recordings.set("rock-kit", {});
      for (const [pitch, time] of [[46, 0], [49, 0], [42, 0.5], [38, 0.6]] as const) kit.hit(pitch, time, 1);
      const [openHat, ...others] = context.sources;
      expect(context.levels[0]!.gain.setTargetAtTime).toHaveBeenCalledWith(0, 0.5, 0.015);
      expect(openHat!.stop).toHaveBeenCalledExactlyOnceWith(expect.closeTo(0.605));
      for (const { stop } of others) expect(stop).not.toHaveBeenCalled();
    });
  });
});

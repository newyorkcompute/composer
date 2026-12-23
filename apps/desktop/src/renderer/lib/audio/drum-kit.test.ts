import { beforeEach, describe, expect, it, vi } from "vitest";

const { sources, FakeSource } = vi.hoisted(() => {
  type SourceOptions = { context: unknown; url: unknown; onended: () => void };
  const sources: FakeSource[] = [];
  class FakeSource {
    connect = vi.fn(() => this);
    start = vi.fn();
    stop = vi.fn();
    constructor(readonly options: SourceOptions) {
      sources.push(this);
    }
  }
  return { sources, FakeSource };
});

vi.mock("tone", () => ({ ToneBufferSource: FakeSource }));

import { DrumKit } from "./drum-kit";

describe("DrumKit", () => {
  const destination = { context: { isOffline: true } };
  let kit: DrumKit;

  beforeEach(() => {
    sources.length = 0;
    vi.stubGlobal(
      "AudioBuffer",
      class {
        copyToChannel = vi.fn();
      },
    );
    kit = new DrumKit(destination as never);
  });

  it("plays hits together, each at its own velocity, without cutting any off", () => {
    kit.hit(36, 1, 0.9);
    kit.hit(38, 1, 0.5);
    kit.hit(36, 1.1, 0.7);

    expect(sources.map((source) => source.start.mock.calls[0])).toEqual([
      [1, 0, undefined, 0.9],
      [1, 0, undefined, 0.5],
      [1.1, 0, undefined, 0.7],
    ]);
    expect(sources.every((source) => source.stop.mock.calls.length === 0)).toBe(true);
    expect(sources[2]!.options.url).toBe(sources[0]!.options.url);
    expect(sources[1]!.options.url).not.toBe(sources[0]!.options.url);
  });

  it("plays in its destination's context, so an export doesn't use the live one", () => {
    kit.hit(42, 0, 1);

    expect(sources[0]!.options.context).toBe(destination.context);
    expect(sources[0]!.connect).toHaveBeenCalledWith(destination);
  });

  it("stops only the hits that are still sounding", () => {
    kit.hit(36, 0, 1);
    kit.hit(46, 0, 1);
    sources[0]!.options.onended();

    kit.stop();

    expect(sources[0]!.stop).not.toHaveBeenCalled();
    expect(sources[1]!.stop).toHaveBeenCalledOnce();
  });
});

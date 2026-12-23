import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const tone = vi.hoisted(() => ({
  addModule: vi.fn(),
  edges: [] as Array<[from: string, to: string]>,
}));

vi.mock("tone", () => {
  const destination = { name: "destination" };
  const connect = (from: { name: string }, to: { name: string }) => {
    tone.edges.push([from.name, to.name]);
  };
  class MockNode {
    constructor(readonly name: string) {}
    connect(target: { name: string }) {
      connect(this, target);
      return this;
    }
    toDestination() {
      return this.connect(destination);
    }
    disconnect() {
      tone.edges = tone.edges.filter(([from]) => from !== this.name);
    }
    dispose() {
      this.disconnect();
    }
  }
  return {
    Volume: class extends MockNode {
      constructor() {
        super("mix");
      }
    },
    Gain: class extends MockNode {
      constructor() {
        super("limiterInput");
      }
    },
    connect,
    getDestination: () => destination,
    getContext: () => ({
      rawContext: { _nativeContext: { audioWorklet: { addModule: tone.addModule } } },
      createAudioWorkletNode: () => new MockNode("limiter"),
    }),
  };
});

import { PlaybackMaster } from "./playback-master";

const DIRECT = [
  ["limiterInput", "destination"],
  ["mix", "limiterInput"],
];

describe("PlaybackMaster", () => {
  beforeEach(() => {
    tone.edges = [];
    tone.addModule.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("puts the limiter between the mix and the output once it loads", async () => {
    const master = new PlaybackMaster();
    expect(tone.edges).toEqual(DIRECT);

    await master.ready;
    expect(tone.edges).toEqual([
      ["mix", "limiterInput"],
      ["limiter", "destination"],
      ["limiterInput", "limiter"],
    ]);

    master.dispose();
    expect(tone.edges).toEqual([]);
  });

  it("still plays, unlimited, when the limiter cannot load", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    tone.addModule.mockRejectedValue(new Error("blocked"));

    await new PlaybackMaster().ready;
    expect(tone.edges).toEqual(DIRECT);
    expect(warn).toHaveBeenCalledOnce();
  });

  it("adds nothing when disposed while loading", async () => {
    const master = new PlaybackMaster();
    master.dispose();
    await master.ready;
    expect(tone.edges).toEqual([]);
  });
});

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
        super("volume");
      }
    },
    Delay: class extends MockNode {
      delayTime = { value: 0 };
      constructor() {
        super("clickInput");
      }
    },
    Gain: class extends MockNode {
      constructor() {
        super("limiterInput");
      }
    },
    Analyser: class extends MockNode {
      constructor() {
        super("analyser");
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

vi.mock("./track-insert-chain", async (importActual) => ({
  ...(await importActual<typeof import("./track-insert-chain")>()),
  TrackInsertChain: class {
    output = {
      connect: ({ name }: { name: string }) => tone.edges.push(["devices", name]),
    };
    sync = vi.fn();
    dispose() {
      tone.edges = tone.edges.filter(([from]) => from !== "devices");
    }
  },
}));

import { LOOKAHEAD_SECONDS } from "./lookahead-limiter";
import { PlaybackMaster } from "./playback-master";

const MIX = [
  ["devices", "volume"],
  ["volume", "limiterInput"],
  ["volume", "analyser"],
  ["clickInput", "limiterInput"],
];
const DIRECT = [["limiterInput", "destination"], ...MIX];

describe("PlaybackMaster", () => {
  beforeEach(() => {
    tone.edges = [];
    tone.addModule.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("puts the limiter between the mix and the output once it loads", async () => {
    const master = new PlaybackMaster([], 0.5);
    expect(tone.edges).toEqual(DIRECT);

    await master.ready;
    expect(tone.edges).toEqual([
      ...MIX,
      ["limiter", "destination"],
      ["limiterInput", "limiter"],
    ]);

    master.dispose();
    expect(tone.edges).toEqual([]);
  });

  it("still plays, unlimited, when the limiter cannot load", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    tone.addModule.mockRejectedValue(new Error("blocked"));

    await new PlaybackMaster([], 0.5).ready;
    expect(tone.edges).toEqual(DIRECT);
    expect(warn).toHaveBeenCalledOnce();
  });

  it("holds the click back as long as devices hold back the mix", async () => {
    const master = new PlaybackMaster([], 0.5);
    await master.ready;
    master.setDeviceLatency(0.012);
    expect(master.clickInput.delayTime.value).toBe(0.012);
    expect(master.latencySeconds).toBe(0.012 + LOOKAHEAD_SECONDS);

    master.setDeviceLatency(0);
    expect(master.clickInput.delayTime.value).toBe(0);
    expect(master.latencySeconds).toBe(LOOKAHEAD_SECONDS);
  });

  it("adds nothing when disposed while loading", async () => {
    const master = new PlaybackMaster([], 0.5);
    master.dispose();
    await master.ready;
    expect(tone.edges).toEqual([]);
  });
});

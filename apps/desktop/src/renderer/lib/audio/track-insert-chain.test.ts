import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createTrackInsert,
  type TrackInsertOf,
  type TrackInserts,
} from "@composer/desktop/shared/track-inserts";

const tone = vi.hoisted(() => ({
  /** Kinds whose constructor throws. */
  broken: new Set<string>(),
  reverbReady: [] as { resolve: () => void; reject: (reason: Error) => void }[],
  created: [] as { kind: string; disposed: boolean }[],
}));

vi.mock("tone", () => {
  class Param {
    constructor(public value: number) {}
    linearRampTo(value: number) {
      this.value = value;
    }
  }
  class Node {
    disposed = false;
    targets = new Set<Node>();
    constructor(public kind: string) {
      if (tone.broken.has(kind)) throw new Error(`no ${kind}`);
      tone.created.push(this);
    }
    connect(target: Node) {
      this.targets.add(target);
      return this;
    }
    disconnect() {
      this.targets.clear();
    }
    dispose() {
      this.disposed = true;
      this.targets.clear();
    }
  }
  return {
    immediate: () => 0,
    Gain: class extends Node {
      gain: Param;
      constructor(value = 1) {
        super("Gain");
        this.gain = new Param(value);
      }
    },
    BiquadFilter: class extends Node {
      frequency: Param;
      gain: Param;
      Q: Param;
      constructor(options: { type: string; frequency: number; gain: number; Q?: number }) {
        super(options.type);
        this.frequency = new Param(options.frequency);
        this.gain = new Param(options.gain);
        this.Q = new Param(options.Q ?? 1);
      }
    },
    Compressor: class extends Node {
      threshold = new Param(0);
      ratio = new Param(0);
      attack = new Param(0);
      release = new Param(0);
      knee = new Param(0);
      constructor() {
        super("Compressor");
      }
    },
    Reverb: class extends Node {
      wet: Param;
      decay: number;
      ready = new Promise<void>((resolve, reject) => tone.reverbReady.push({ resolve, reject }));
      constructor(options: { decay: number; wet: number }) {
        super("Reverb");
        this.wet = new Param(options.wet);
        this.decay = options.decay;
      }
    },
  };
});

import { insertTailSeconds, TrackInsertChain } from "./track-insert-chain";

type FakeNode = {
  kind: string;
  disposed: boolean;
  targets: Set<FakeNode>;
  gain: { value: number };
  frequency: { value: number };
  wet: { value: number };
  decay: number;
};

/** Every path the sound can take from the chain's input to its output, without plain gains. */
function paths(chain: TrackInsertChain): string[] {
  const walk = (node: FakeNode, trail: string[]): string[] => {
    if (node === (chain.output as unknown)) return [trail.join(" > ")];
    return [...node.targets].flatMap((next) =>
      walk(next, next.kind === "Gain" ? trail : [...trail, next.kind]),
    );
  };
  return walk(chain.input as unknown as FakeNode, []);
}

const created = (kind: string) =>
  (tone.created as FakeNode[]).filter((node) => node.kind === kind);

const EQ_PATH = "lowshelf > peaking > peaking > highshelf";
const eq = createTrackInsert("eq", "eq");
const compressor = createTrackInsert("compressor", "compressor");
const reverb = createTrackInsert("reverb", "reverb");

beforeEach(() => {
  vi.useFakeTimers();
  tone.broken.clear();
  tone.reverbReady.length = 0;
  tone.created.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("TrackInsertChain", () => {
  it("passes the sound straight through without devices", () => {
    expect(paths(new TrackInsertChain([]))).toEqual([""]);
  });

  it("runs the sound through the devices that are on, in order", () => {
    const chain = new TrackInsertChain([compressor, { ...reverb, bypass: true }, eq]);
    expect(paths(chain)).toEqual([`Compressor > ${EQ_PATH}`]);
  });

  it("changes settings in place, without a dip in the sound", () => {
    const chain = new TrackInsertChain([eq]);
    chain.sync([{ ...eq, lowDb: 6, lowHz: 200 }]);
    expect(created("lowshelf")).toHaveLength(1);
    expect(created("lowshelf")[0]!.gain.value).toBe(6);
    expect(created("lowshelf")[0]!.frequency.value).toBe(200);
    expect(chain.output.gain.value).toBe(1);
  });

  it("fades out before it rewires, and keeps the nodes of devices that stay", () => {
    const chain = new TrackInsertChain([eq, compressor]);
    chain.sync([compressor, eq]);
    expect(paths(chain)).toEqual([`${EQ_PATH} > Compressor`]);
    expect(chain.output.gain.value).toBe(0);

    vi.runAllTimers();
    expect(paths(chain)).toEqual([`Compressor > ${EQ_PATH}`]);
    expect(chain.output.gain.value).toBe(1);
    expect(created("Compressor")).toHaveLength(1);

    chain.sync([eq]);
    vi.runAllTimers();
    expect(paths(chain)).toEqual([EQ_PATH]);
    expect(created("Compressor")[0]!.disposed).toBe(true);
  });

  it("wires the newest order when it changes again during the fade", () => {
    const chain = new TrackInsertChain([]);
    chain.sync([eq]);
    chain.sync([eq, compressor]);
    vi.runAllTimers();
    expect(paths(chain)).toEqual([`${EQ_PATH} > Compressor`]);
  });

  it("does nothing after it is disposed", () => {
    const chain = new TrackInsertChain([eq]);
    chain.sync([]);
    chain.dispose();
    vi.runAllTimers();
    chain.sync([compressor]);
    vi.runAllTimers();
    expect(created("Compressor")).toHaveLength(0);
    expect(tone.created.filter(({ disposed }) => !disposed)).toEqual([]);
  });
});

describe("a device that can't start", () => {
  const setup = (inserts: TrackInserts) => {
    const onInsertWarning = vi.fn();
    const onInsertRecovered = vi.fn();
    const chain = new TrackInsertChain(inserts, { onInsertWarning, onInsertRecovered });
    return { chain, onInsertWarning, onInsertRecovered };
  };

  it("is skipped with a warning, and tried again once its settings change", async () => {
    tone.broken.add("Compressor");
    const { chain, onInsertWarning, onInsertRecovered } = setup([eq, compressor]);
    expect(paths(chain)).toEqual([EQ_PATH]);
    expect(onInsertWarning).toHaveBeenCalledExactlyOnceWith({
      insertId: "compressor",
      type: "compressor",
      message: "Compressor could not start, so the sound skips it.",
    });

    tone.broken.clear();
    chain.sync([eq, compressor]);
    vi.runAllTimers();
    expect(paths(chain)).toEqual([EQ_PATH]);

    chain.sync([eq, { ...compressor, ratio: 4 }]);
    await vi.runAllTimersAsync();
    expect(paths(chain)).toEqual([`${EQ_PATH} > Compressor`]);
    expect(onInsertRecovered).toHaveBeenCalledWith("compressor");
  });

  it("is tried again after it is turned off and on", () => {
    tone.broken.add("Compressor");
    const { chain } = setup([compressor]);
    tone.broken.clear();
    chain.sync([{ ...compressor, bypass: true }]);
    chain.sync([compressor]);
    vi.runAllTimers();
    expect(paths(chain)).toEqual(["Compressor"]);
  });

  it("is taken out when its reverb tail can't be made", async () => {
    const { chain, onInsertWarning } = setup([eq, reverb]);
    tone.reverbReady[0]!.reject(new Error("no memory"));
    await chain.ready;
    expect(paths(chain)).toEqual([EQ_PATH]);
    expect(onInsertWarning).toHaveBeenCalledOnce();
  });
});

describe("reverb", () => {
  const start = async (insert: TrackInsertOf<"reverb"> = reverb) => {
    const chain = new TrackInsertChain([insert]);
    tone.reverbReady[0]!.resolve();
    await chain.ready;
    return chain;
  };

  it("is ready once its tail is made", async () => {
    const chain = new TrackInsertChain([reverb]);
    const onReady = vi.fn();
    void chain.ready.then(onReady);
    await vi.runAllTimersAsync();
    expect(onReady).not.toHaveBeenCalled();
    tone.reverbReady[0]!.resolve();
    await vi.runAllTimersAsync();
    expect(onReady).toHaveBeenCalled();
  });

  it("changes its amount in place", async () => {
    const chain = await start();
    chain.sync([{ ...reverb, wet: 0.7 }]);
    await vi.runAllTimersAsync();
    expect(created("Reverb").map(({ wet }) => wet.value)).toEqual([0.7]);
  });

  it("keeps the old tail until a dragged decay rests and the new one is made", async () => {
    const chain = await start();
    chain.sync([{ ...reverb, decaySeconds: 2 }]);
    chain.sync([{ ...reverb, decaySeconds: 3 }]);
    await vi.runAllTimersAsync();
    expect(created("Reverb").map(({ decay }) => decay)).toEqual([1.2, 3]);
    expect(paths(chain)).toEqual(["Reverb"]);
    expect(created("Reverb")[0]!.disposed).toBe(false);

    tone.reverbReady[1]!.resolve();
    await vi.runAllTimersAsync();
    expect(paths(chain)).toEqual(["Reverb"]);
    expect(created("Reverb").map(({ disposed }) => disposed)).toEqual([true, false]);
  });

  it("drops a tail that is no longer wanted when it arrives", async () => {
    const chain = await start();
    chain.sync([{ ...reverb, decaySeconds: 3 }]);
    await vi.runAllTimersAsync();
    chain.sync([reverb]);
    tone.reverbReady[1]!.resolve();
    await vi.runAllTimersAsync();
    expect(created("Reverb").map(({ disposed }) => disposed)).toEqual([false, true]);
  });
});

describe("insertTailSeconds", () => {
  it("adds up the reverbs that are heard", () => {
    const long = { ...reverb, preDelaySeconds: 0.02, decaySeconds: 1.5 };
    expect(insertTailSeconds([eq, long])).toBeCloseTo(1.52);
    expect(insertTailSeconds([long, { ...long, id: "b" }])).toBeCloseTo(3.04);
    expect(insertTailSeconds([{ ...long, wet: 0 }, { ...long, id: "b", bypass: true }])).toBe(0);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { plugins } from "./plugins";
import {
  createPluginInsert,
  createTrackInsert,
  type TrackInsertOf,
  type TrackInserts,
  type TrackInsertType,
} from "@composer/song/track-inserts";
import { insertAutomationTarget } from "@composer/song/automation-targets";

const tone = vi.hoisted(() => ({
  /** Kinds whose constructor throws. */
  broken: new Set<string>(),
  effects: [] as {
    settings: { name: string; signal: { value: number } }[];
    places: [number, number][];
    output: { disposed: boolean };
  }[],
  now: 0,
  reverbReady: [] as { resolve: () => void; reject: (reason: Error) => void }[],
  created: [] as { kind: string; disposed: boolean }[],
}));

vi.mock("tone", () => {
  class Param {
    /** What is scheduled from the last hold on. */
    schedule: [string, number, number][] = [];
    constructor(public value: number) {}
    linearRampTo(value: number) {
      this.value = value;
      this.schedule = [];
    }
    cancelAndHoldAtTime() {
      this.schedule = [];
    }
    setValueAtTime(value: number, time: number) {
      this.schedule.push(["set", value, time]);
    }
    linearRampToValueAtTime(value: number, time: number) {
      this.schedule.push(["linear", value, time]);
    }
    exponentialRampToValueAtTime(value: number, time: number) {
      this.schedule.push(["exponential", value, time]);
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
    now: () => tone.now,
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
    Analyser: class extends Node {
      constructor() {
        super("Analyser");
      }
      getValue() {
        return new Float32Array([-20]);
      }
    },
    getContext: () => ({ sampleRate: 48_000 }),
    Delay: class extends Node {
      delayTime: Param;
      constructor(delayTime: number) {
        super("Delay");
        this.delayTime = new Param(delayTime);
      }
    },
    CrossFade: class extends Node {
      a = new Node("Dry");
      b = new Node("Wet");
      output = new Node("Mix");
      fade: Param;
      constructor(fade: number) {
        super("CrossFade");
        this.fade = new Param(fade);
        this.a.connect(this.output);
        this.b.connect(this.output);
      }
      dispose() {
        super.dispose();
        for (const node of [this.a, this.b, this.output]) node.dispose();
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
      decay: number;
      ready = new Promise<void>((resolve, reject) => tone.reverbReady.push({ resolve, reject }));
      constructor(options: { decay: number }) {
        super("Reverb");
        this.decay = options.decay;
      }
    },
  };
});

vi.mock("./effect-node", async () => {
  const { Gain, Analyser } = await import("tone");
  return {
    createDuckerEffectNode() {
      const input = new Gain(1);
      const output = new Analyser();
      input.connect(output);
      return { input, otherInput: output, output, settings: [], ready: Promise.resolve(), dispose: () => output.dispose() };
    },
    createEffectNode(insert: Record<string, unknown>) {
      const effect = {
        input: new Gain(1),
        output: new Gain(1),
        settings: Object.entries(insert)
          .filter(([, value]) => typeof value === "number")
          .map(([name, value]) => ({ name, signal: new Gain(value as number).gain })),
        places: [] as [number, number][],
        ready: Promise.resolve(),
        moveTo: (turns: number, time: number) => effect.places.push([turns, time]),
        dispose: () => effect.output.dispose(),
      };
      effect.input.connect(effect.output);
      tone.effects.push(effect as never);
      return effect;
    },
  };
});

import { insertTailSeconds, TrackInsertChain } from "./track-insert-chain";

type FakeParam = { value: number; schedule: [string, number, number][] };

type FakeNode = {
  kind: string;
  disposed: boolean;
  targets: Set<FakeNode>;
  delayTime: { value: number };
  gain: FakeParam;
  frequency: FakeParam;
  Q: FakeParam;
  fade: FakeParam;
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

const REVERB_PATHS = ["Dry > Mix", "Reverb > Wet > Mix"];
const EQ_PATH = "lowshelf > peaking > peaking > highshelf";
const eq = createTrackInsert("eq", "eq");
const compressor = createTrackInsert("compressor", "compressor");
const reverb = createTrackInsert("reverb", "reverb");
const delay = createTrackInsert("delay", "delay");
const filter = createTrackInsert("filter", "filter");
/** Seconds a beat lasts at 120 BPM. */
const BEAT = 0.5;

beforeEach(() => {
  vi.useFakeTimers();
  tone.broken.clear();
  tone.now = 0;
  tone.reverbReady.length = 0;
  tone.created.length = 0;
  tone.effects.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("TrackInsertChain", () => {
  it("passes the sound straight through without devices", () => {
    expect(paths(new TrackInsertChain([], BEAT))).toEqual([""]);
  });

  it("runs the sound through the devices that are on, in order", () => {
    const chain = new TrackInsertChain([compressor, { ...reverb, bypass: true }, eq], BEAT);
    expect(paths(chain)).toEqual([`Compressor > ${EQ_PATH}`]);
  });

  it("changes settings in place, without a dip in the sound", () => {
    const chain = new TrackInsertChain([eq], BEAT);
    chain.sync([{ ...eq, lowDb: 6, lowHz: 200 }], BEAT);
    expect(created("lowshelf")).toHaveLength(1);
    expect(created("lowshelf")[0]!.gain.value).toBe(6);
    expect(created("lowshelf")[0]!.frequency.value).toBe(200);
    expect(chain.output.gain.value).toBe(1);
  });

  it("fades out before it rewires, and keeps the nodes of devices that stay", () => {
    const chain = new TrackInsertChain([eq, compressor], BEAT);
    chain.sync([compressor, eq], BEAT);
    expect(paths(chain)).toEqual([`${EQ_PATH} > Compressor`]);
    expect(chain.output.gain.value).toBe(0);

    vi.runAllTimers();
    expect(paths(chain)).toEqual([`Compressor > ${EQ_PATH}`]);
    expect(chain.output.gain.value).toBe(1);
    expect(created("Compressor")).toHaveLength(1);

    chain.sync([eq], BEAT);
    vi.runAllTimers();
    expect(paths(chain)).toEqual([EQ_PATH]);
    expect(created("Compressor")[0]!.disposed).toBe(true);
  });

  it("swaps a compressor for one that can listen, and connects it to the other track", () => {
    const kick = new TrackInsertChain([], BEAT);
    const chain = new TrackInsertChain([compressor], BEAT);
    const listening = { ...compressor, sidechainTrackId: "kick" };
    const heardFrom = () => (kick.output as unknown as FakeNode).targets.size;
    const listen = (to = kick) =>
      chain.setSidechains(new Map([["compressor", { source: to.output, aheadSeconds: 0 }]]));

    chain.sync([listening], BEAT);
    listen();
    vi.runAllTimers();
    expect(paths(chain).join()).not.toContain("Compressor");
    expect(created("Compressor")[0]!.disposed).toBe(true);
    expect(heardFrom()).toBe(1);

    listen();
    expect(heardFrom()).toBe(1);
    chain.setSidechains(new Map());
    expect(heardFrom()).toBe(0);

    listen();
    chain.sync([compressor], BEAT);
    vi.runAllTimers();
    expect(paths(chain)).toEqual(["Compressor"]);
    expect(heardFrom()).toBe(0);
  });

  it("wires the newest order when it changes again during the fade", () => {
    const chain = new TrackInsertChain([], BEAT);
    chain.sync([eq], BEAT);
    chain.sync([eq, compressor], BEAT);
    vi.runAllTimers();
    expect(paths(chain)).toEqual([`${EQ_PATH} > Compressor`]);
  });

  it("shows the spectrum of an EQ that is on", () => {
    const chain = new TrackInsertChain([eq, compressor], BEAT);
    expect(chain.getSpectrum("eq")).toEqual(new Float32Array([-20]));
    expect(chain.getSpectrum("compressor")).toBeNull();
    chain.sync([{ ...eq, bypass: true }, compressor], BEAT);
    vi.runAllTimers();
    expect(chain.getSpectrum("eq")).toBeNull();
  });

  it("keeps an EQ's spectrum after the chain is rewired", () => {
    const chain = new TrackInsertChain([eq, compressor], BEAT);
    chain.sync([compressor, eq], BEAT);
    vi.runAllTimers();
    const [analyser] = created("Analyser");
    expect(created("highshelf")[0]!.targets.has(analyser!)).toBe(true);
  });

  it("keeps a delay in time when the tempo changes", () => {
    const times = () => created("Delay").map(({ delayTime }) => delayTime.value);
    const chain = new TrackInsertChain([delay], BEAT);
    // The browser adds 128 samples to the loop.
    expect(times()).toEqual([0.25, 0.25 - 128 / 48_000]);
    chain.sync([delay], 1);
    expect(times()).toEqual([0.5, 0.5 - 128 / 48_000]);
  });

  it("gives a filter's resonance only to the cuts in use", () => {
    const chain = new TrackInsertChain([{ ...filter, highCutHz: 1000, resonanceDb: 12 }], BEAT);
    expect(paths(chain)).toEqual(["highpass > lowpass"]);
    expect(created("highpass")[0]!.Q.value).toBe(-3);
    expect(created("lowpass")[0]!.Q.value).toBe(9);
  });

  it("does nothing after it is disposed", () => {
    const chain = new TrackInsertChain([eq], BEAT);
    chain.sync([], BEAT);
    chain.dispose();
    vi.runAllTimers();
    chain.sync([compressor], BEAT);
    vi.runAllTimers();
    expect(created("Compressor")).toHaveLength(0);
    expect(tone.created.filter(({ disposed }) => !disposed)).toEqual([]);
  });
});

describe("a device that can't start", () => {
  const setup = (inserts: TrackInserts) => {
    const onInsertWarning = vi.fn();
    const onInsertRecovered = vi.fn();
    const chain = new TrackInsertChain(inserts, BEAT, { onInsertWarning, onInsertRecovered });
    return { chain, onInsertWarning, onInsertRecovered };
  };

  it("is skipped with a warning, and tried again once its settings change", async () => {
    tone.broken.add("Compressor");
    const { chain, onInsertWarning, onInsertRecovered } = setup([eq, compressor]);
    expect(paths(chain)).toEqual([EQ_PATH]);
    expect(onInsertWarning).toHaveBeenCalledExactlyOnceWith({
      insertId: "compressor",
      name: "Compressor",
      message: "Compressor could not start, so the sound skips it.",
    });

    tone.broken.clear();
    chain.sync([eq, compressor], BEAT);
    vi.runAllTimers();
    expect(paths(chain)).toEqual([EQ_PATH]);

    chain.sync([eq, { ...compressor, ratio: 4 }], BEAT);
    await vi.runAllTimersAsync();
    expect(paths(chain)).toEqual([`${EQ_PATH} > Compressor`]);
    expect(onInsertRecovered).toHaveBeenCalledWith("compressor");
  });

  it("is tried again after it is turned off and on", () => {
    tone.broken.add("Compressor");
    const { chain } = setup([compressor]);
    tone.broken.clear();
    chain.sync([{ ...compressor, bypass: true }], BEAT);
    chain.sync([compressor], BEAT);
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
    const chain = new TrackInsertChain([insert], BEAT);
    tone.reverbReady[0]!.resolve();
    await chain.ready;
    return chain;
  };

  it("is ready once its tail is made", async () => {
    const chain = new TrackInsertChain([reverb], BEAT);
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
    chain.sync([{ ...reverb, wet: 0.7 }], BEAT);
    await vi.runAllTimersAsync();
    expect(created("CrossFade").map(({ fade }) => fade.value)).toEqual([0.7]);
  });

  it("keeps the old tail until a dragged decay rests and the new one is made", async () => {
    const chain = await start();
    chain.sync([{ ...reverb, decaySeconds: 2 }], BEAT);
    chain.sync([{ ...reverb, decaySeconds: 3 }], BEAT);
    await vi.runAllTimersAsync();
    expect(created("Reverb").map(({ decay }) => decay)).toEqual([1.2, 3]);
    expect(paths(chain)).toEqual(REVERB_PATHS);
    expect(created("Reverb")[0]!.disposed).toBe(false);

    tone.reverbReady[1]!.resolve();
    await vi.runAllTimersAsync();
    expect(paths(chain)).toEqual(REVERB_PATHS);
    expect(created("Reverb").map(({ disposed }) => disposed)).toEqual([true, false]);
  });

  it("drops a tail that is no longer wanted when it arrives", async () => {
    const chain = await start();
    chain.sync([{ ...reverb, decaySeconds: 3 }], BEAT);
    await vi.runAllTimersAsync();
    chain.sync([reverb], BEAT);
    tone.reverbReady[1]!.resolve();
    await vi.runAllTimersAsync();
    expect(created("Reverb").map(({ disposed }) => disposed)).toEqual([false, true]);
  });
});

describe("automation", () => {
  const lane = (type: TrackInsertType, name: string, points: [beat: number, value: number][]) => ({
    target: insertAutomationTarget({ id: type, type }, name)!,
    enabled: true,
    interpolation: "linear" as const,
    points: points.map(([beat, value]) => ({ id: `ap-${beat}`, beat, value })),
  });
  const sweep = [lane("filter", "highCutHz", [[0, 200], [4, 3200]])];
  const window = { windowStartBeat: 0, windowEndBeat: 8, secondsPerBeat: BEAT, audioStartTime: 10 };
  const cutoff = () => created("lowpass").at(-1)!.frequency;

  it("sweeps a cut along its curve", () => {
    const chain = new TrackInsertChain([filter], BEAT);
    chain.automate(sweep, window);
    expect(cutoff().schedule).toEqual([
      ["set", 200, 10],
      ["exponential", 3200, 12],
      ["exponential", 3200, 14],
    ]);
    expect(created("highpass")[0]!.frequency.schedule).toEqual([]);
  });

  it("keeps sweeping while another setting is dragged", () => {
    const chain = new TrackInsertChain([filter], BEAT);
    chain.automate(sweep, window);
    tone.now = 11;
    chain.sync([{ ...filter, resonanceDb: 6 }], BEAT);
    const [start, end] = cutoff().schedule;
    expect(start![0]).toBe("set");
    expect(start![1]).toBeCloseTo(800);
    expect(start![2]).toBe(11);
    expect(end).toEqual(["exponential", 3200, 12]);
    expect(created("lowpass")[0]!.Q.schedule[0]).toEqual(["set", 3, 11]);
  });

  it("picks the curve up when a device is turned on partway", () => {
    const chain = new TrackInsertChain([{ ...filter, bypass: true }], BEAT);
    chain.automate(sweep, window);
    tone.now = 11;
    chain.sync([filter], BEAT);
    vi.runAllTimers();
    expect(cutoff().schedule[0]![1]).toBeCloseTo(800);
  });

  it("goes back to the device's own setting without the curve, or when playback stops", () => {
    const chain = new TrackInsertChain([filter], BEAT);
    for (const stop of [() => chain.automate([], window), () => chain.stopAutomation()]) {
      chain.automate(sweep, window);
      cutoff().value = 200;
      stop();
      expect(cutoff()).toMatchObject({ value: 20_000, schedule: [] });
    }
  });

  it("keeps a reverb's curve while a new tail is made", async () => {
    const chain = new TrackInsertChain([reverb], BEAT);
    chain.automate([lane("reverb", "wet", [[0, 0], [4, 1]])], window);
    chain.sync([{ ...reverb, decaySeconds: 3 }], BEAT);
    tone.reverbReady[0]!.resolve();
    await vi.runAllTimersAsync();
    expect(created("CrossFade")).toHaveLength(1);
    expect(created("CrossFade")[0]!.fade.schedule).toContainEqual(["linear", 1, 12]);
  });
});

describe("effects from the effects package", () => {
  const tremolo = { ...createTrackInsert("tremolo", "tremolo"), rateHz: 3 };
  const window = { windowStartBeat: 5, windowEndBeat: 8, secondsPerBeat: BEAT, audioStartTime: 1 };

  it("follow their settings", () => {
    const chain = new TrackInsertChain([tremolo], BEAT);
    chain.sync([{ ...tremolo, depth: 0.9 }], BEAT);
    const depth = tone.effects[0]!.settings.find(({ name }) => name === "depth");
    expect(depth?.signal.value).toBe(0.9);
  });

  it("start in their cycle where the song does", () => {
    const chain = new TrackInsertChain([tremolo], BEAT);
    expect(tone.effects[0]!.places).toEqual([]);
    chain.automate([], window);
    expect(tone.effects[0]!.places).toEqual([[7.5, 1]]);
  });

  it("join the cycle when they are added during playback", () => {
    const chain = new TrackInsertChain([], BEAT);
    chain.automate([], window);
    tone.now = 2;
    chain.sync([tremolo], BEAT);
    vi.runAllTimers();
    expect(tone.effects[0]!.places).toEqual([[10.5, 2]]);
  });
});

describe("insertTailSeconds", () => {
  it("waits as long as a plugin has said it rings on, on its own track", () => {
    const plugin = createPluginInsert("Reverb", "plugin");
    plugins.setTail({ channelId: "track", insertId: "plugin" }, 10);
    // A duplicated track keeps the ids of its devices.
    plugins.setTail({ channelId: "copy", insertId: "plugin" }, 1);
    expect(insertTailSeconds("track", [plugin], BEAT)).toBe(10);
  });

  it("adds up the reverbs that are heard", () => {
    const long = { ...reverb, preDelaySeconds: 0.02, decaySeconds: 1.5 };
    expect(insertTailSeconds("track", [eq, long], BEAT)).toBeCloseTo(1.52);
    expect(insertTailSeconds("track", [long, { ...long, id: "b" }], BEAT)).toBeCloseTo(3.04);
    expect(insertTailSeconds("track", [{ ...long, wet: 0 }, { ...long, id: "b", bypass: true }], BEAT)).toBe(0);
  });

  it("waits for a delay's echoes to fade", () => {
    expect(insertTailSeconds("track", [{ ...delay, timeBeats: 1, feedback: 0 }], BEAT)).toBe(0.5);
    // 0.5 to the tenth is the first echo below a thousandth.
    expect(insertTailSeconds("track", [{ ...delay, timeBeats: 1, feedback: 0.5 }], BEAT)).toBe(5.5);
    expect(insertTailSeconds("track", [{ ...delay, wet: 0 }], BEAT)).toBe(0);
    const flanger = createTrackInsert("flanger");
    expect(insertTailSeconds("track", [{ ...flanger, feedback: 0 }], BEAT)).toBe(0.0075);
    expect(insertTailSeconds("track", [{ ...flanger, feedback: 0.9 }], BEAT)).toBeCloseTo(0.5025);
  });
});

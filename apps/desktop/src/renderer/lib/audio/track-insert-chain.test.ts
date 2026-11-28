import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultTrackInserts } from "@composer/desktop/shared/track-inserts";

type ConnectEdge = { from: string; to: string };

const toneState = vi.hoisted(() => ({
  edges: [] as ConnectEdge[],
  instances: [] as Array<{ kind: string; id: string; params: Record<string, unknown> }>,
  nextId: 0,
  reverbReadyReject: false,
  reverbConstructorReject: false,
  eqConstructorReject: false,
  compressorConstructorReject: false,
  autoResolveReady: true,
  readyResolvers: [] as Array<(value: void) => void>,
  readyRejectors: [] as Array<(reason?: unknown) => void>,
}));

vi.mock("tone", () => {
  class Connectable {
    id: string;
    disposed = false;
    downstreamIds: string[] = [];
    constructor(public kind: string, public params: Record<string, unknown> = {}) {
      this.id = `${kind}-${toneState.nextId++}`;
      toneState.instances.push({ kind, id: this.id, params });
    }
    connect(target: Connectable) {
      toneState.edges.push({ from: this.id, to: target.id });
      this.downstreamIds.push(target.id);
      return this;
    }
    disconnect() {
      toneState.edges = toneState.edges.filter(
        (edge) => edge.from !== this.id && edge.to !== this.id,
      );
      this.downstreamIds.length = 0;
    }
    dispose() {
      this.disposed = true;
    }
  }

  class MockGain extends Connectable {
    gain = { value: 1 };
    constructor(value?: number) {
      super("Gain", { value });
    }
  }

  class MockEQ3 extends Connectable {
    low = { value: 0 };
    mid = { value: 0 };
    high = { value: 0 };
    constructor(params: { low?: number; mid?: number; high?: number }) {
      if (toneState.eqConstructorReject) throw new Error("eq ctor failed");
      super("EQ3", params);
      this.low.value = params.low ?? 0;
      this.mid.value = params.mid ?? 0;
      this.high.value = params.high ?? 0;
    }
  }

  class MockCompressor extends Connectable {
    threshold = { value: 0 };
    ratio = { value: 1 };
    attack = { value: 0.01 };
    release = { value: 0.2 };
    knee = { value: 6 };
    constructor(params: Record<string, number>) {
      if (toneState.compressorConstructorReject) throw new Error("compressor ctor failed");
      super("Compressor", params);
    }
  }

  class MockReverb extends Connectable {
    private _decay = 1;
    private _preDelay = 0;
    wet = { value: 0 };
    ready: Promise<void>;
    generate = vi.fn(async () => undefined);

    constructor(params: { decay?: number; preDelay?: number; wet?: number }) {
      if (toneState.reverbConstructorReject) throw new Error("reverb ctor failed");
      super("Reverb", params);
      this._decay = params.decay ?? 1;
      this._preDelay = params.preDelay ?? 0;
      this.wet.value = params.wet ?? 0;
      this.ready = this.createReadyPromise();
    }

    get decay() {
      return this._decay;
    }
    set decay(value: number) {
      this._decay = value;
      this.ready = this.createReadyPromise();
    }

    get preDelay() {
      return this._preDelay;
    }
    set preDelay(value: number) {
      this._preDelay = value;
      this.ready = this.createReadyPromise();
    }

    private createReadyPromise(): Promise<void> {
      return new Promise<void>((resolve, reject) => {
        toneState.readyResolvers.push(resolve);
        toneState.readyRejectors.push(reject);
        if (toneState.autoResolveReady) {
          queueMicrotask(() => {
            if (toneState.reverbReadyReject) {
              reject(new Error("ready failed"));
            } else {
              resolve();
            }
          });
        }
      });
    }
  }

  return {
    Gain: MockGain,
    EQ3: MockEQ3,
    Compressor: MockCompressor,
    Reverb: MockReverb,
  };
});

import * as Tone from "tone";
import {
  computeMaxReverbTailExtensionSeconds,
  computeReverbTailExtensionSeconds,
  createTrackInsertChain,
  disposeTrackInsertChain,
  resetTrackInsertChainWarningsForTests,
  syncTrackInsertChain,
  wireChain,
} from "./track-insert-chain";

function nodeId(node: unknown): string {
  return (node as { id: string }).id;
}

function hasEdge(from: unknown, to: unknown): boolean {
  return toneState.edges.some(
    (edge) => edge.from === nodeId(from) && edge.to === nodeId(to),
  );
}

function sequentialPathFromInput(chain: ReturnType<typeof createTrackInsertChain>): string[] {
  const byId = new Map(toneState.instances.map((instance) => [instance.id, instance.kind]));
  const path: string[] = [byId.get(nodeId(chain.input))!];
  let currentId = nodeId(chain.input);
  const visited = new Set<string>();
  while (true) {
    const outgoing = toneState.edges.filter((edge) => edge.from === currentId);
    if (outgoing.length !== 1) break;
    const nextId = outgoing[0]!.to;
    if (visited.has(nextId)) break;
    visited.add(nextId);
    const kind = byId.get(nextId);
    if (!kind) break;
    path.push(kind);
    currentId = nextId;
    if (kind === "Gain" && nextId === nodeId(chain.output)) break;
  }
  return path;
}

function resolveReady(index: number): void {
  toneState.readyResolvers[index]?.();
}

function rejectReady(index: number, reason: Error): void {
  toneState.readyRejectors[index]?.(reason);
}

beforeEach(() => {
  toneState.edges.length = 0;
  toneState.instances.length = 0;
  toneState.nextId = 0;
  toneState.reverbReadyReject = false;
  toneState.reverbConstructorReject = false;
  toneState.eqConstructorReject = false;
  toneState.compressorConstructorReject = false;
  toneState.autoResolveReady = true;
  toneState.readyResolvers.length = 0;
  toneState.readyRejectors.length = 0;
  resetTrackInsertChainWarningsForTests();
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("track insert chain", () => {
  it("wires sequentially with Tone connect return semantics (no parallel dry path)", async () => {
    const inserts = createDefaultTrackInserts();
    inserts.eq.bypass = false;
    inserts.compressor.bypass = false;
    inserts.reverb.bypass = false;

    const chain = createTrackInsertChain(inserts);
    await chain.ready;

    expect(sequentialPathFromInput(chain)).toEqual([
      "Gain",
      "EQ3",
      "Compressor",
      "Reverb",
      "Gain",
    ]);
    expect(hasEdge(chain.input, chain.output)).toBe(false);
    disposeTrackInsertChain(chain);
  });

  it("preserves downstream output connections across topology rebuild", async () => {
    const inserts = createDefaultTrackInserts();
    inserts.eq.bypass = false;

    const chain = createTrackInsertChain(inserts);
    const sentinel = new Tone.Gain(1);
    chain.output.connect(sentinel);
    await chain.ready;
    expect(hasEdge(chain.output, sentinel)).toBe(true);

    inserts.eq.bypass = true;
    await syncTrackInsertChain(chain, inserts);

    expect(hasEdge(chain.output, sentinel)).toBe(true);
    expect(chain.nodes.eq).toBeNull();
    expect(hasEdge(chain.input, chain.output)).toBe(true);
    disposeTrackInsertChain(chain);
  });

  it("starts enabled reverb dry and applies committed wet after ready", async () => {
    toneState.autoResolveReady = false;
    const inserts = createDefaultTrackInserts();
    inserts.reverb.bypass = false;
    inserts.reverb.wet = 0.4;

    const chain = createTrackInsertChain(inserts);
    expect(chain.nodes.reverb?.wet.value).toBe(0);

    resolveReady(0);
    await chain.ready;

    expect(chain.nodes.reverb?.wet.value).toBe(0.4);
    disposeTrackInsertChain(chain);
  });

  it("increments reverbGeneration on timing and wet-only writes", async () => {
    toneState.autoResolveReady = false;
    const inserts = createDefaultTrackInserts();
    inserts.reverb.bypass = false;
    inserts.reverb.wet = 0.4;

    const chain = createTrackInsertChain(inserts);
    resolveReady(0);
    await chain.ready;
    const afterInitial = chain.reverbGeneration;

    inserts.reverb.decaySeconds = 2;
    const timingPending = syncTrackInsertChain(chain, inserts);
    expect(chain.reverbGeneration).toBe(afterInitial + 1);
    expect(chain.nodes.reverb?.wet.value).toBe(0);
    resolveReady(1);
    await timingPending;

    inserts.reverb.wet = 0.55;
    await syncTrackInsertChain(chain, inserts);
    expect(chain.reverbGeneration).toBe(afterInitial + 2);
    expect(chain.nodes.reverb?.wet.value).toBe(0.55);
    disposeTrackInsertChain(chain);
  });

  it("applies latest wet after timing pending then wet-only during same ready", async () => {
    toneState.autoResolveReady = false;
    const inserts = createDefaultTrackInserts();
    inserts.reverb.bypass = false;
    inserts.reverb.wet = 0.4;

    const chain = createTrackInsertChain(inserts);
    resolveReady(0);
    await chain.ready;

    inserts.reverb.decaySeconds = 1.8;
    const timingPending = syncTrackInsertChain(chain, inserts);
    inserts.reverb.wet = 0.65;
    const wetPending = syncTrackInsertChain(chain, inserts);

    resolveReady(1);
    await timingPending;
    await wetPending;

    expect(chain.nodes.reverb?.wet.value).toBe(0.65);
    expect(chain.warnings).toHaveLength(0);
    disposeTrackInsertChain(chain);
  });

  it("ignores stale reverb failure after a newer successful regeneration", async () => {
    toneState.autoResolveReady = false;
    const inserts = createDefaultTrackInserts();
    inserts.reverb.bypass = false;
    inserts.reverb.wet = 0.5;

    const chain = createTrackInsertChain(inserts);
    const firstPending = chain.ready;

    inserts.reverb.decaySeconds = 1.8;
    const secondPending = syncTrackInsertChain(chain, inserts);

    rejectReady(0, new Error("stale A"));
    await firstPending.catch(() => undefined);

    resolveReady(1);
    await secondPending;

    expect(chain.nodes.reverb?.wet.value).toBe(0.5);
    expect(chain.nodes.reverb).not.toBeNull();
    expect(chain.warnings).toHaveLength(0);
    disposeTrackInsertChain(chain);
  });

  it("removes failed reverb node and rewires without it", async () => {
    toneState.autoResolveReady = false;
    const inserts = createDefaultTrackInserts();
    inserts.eq.bypass = false;
    inserts.reverb.bypass = false;
    inserts.reverb.wet = 0.5;

    const chain = createTrackInsertChain(inserts);
    const sentinel = new Tone.Gain(1);
    chain.output.connect(sentinel);

    rejectReady(0, new Error("latest failed"));
    await chain.ready;

    expect(chain.nodes.reverb).toBeNull();
    expect(sequentialPathFromInput(chain)).toEqual(["Gain", "EQ3", "Gain"]);
    expect(hasEdge(chain.input, chain.output)).toBe(false);
    expect(hasEdge(chain.output, sentinel)).toBe(true);
    expect(chain.degradedSlots.has("reverb")).toBe(true);
    disposeTrackInsertChain(chain);
  });

  it("does not recreate degraded reverb until params change", async () => {
    toneState.autoResolveReady = false;
    const inserts = createDefaultTrackInserts();
    inserts.reverb.bypass = false;

    const chain = createTrackInsertChain(inserts);
    await Promise.resolve();
    rejectReady(0, new Error("failed"));
    await chain.ready;

    await syncTrackInsertChain(chain, inserts);
    expect(chain.nodes.reverb).toBeNull();

    inserts.reverb.decaySeconds = 2.2;
    const retryPending = syncTrackInsertChain(chain, inserts);
    resolveReady(1);
    await retryPending;
    expect(chain.nodes.reverb).not.toBeNull();
    disposeTrackInsertChain(chain);
  });

  it("retries degraded reverb after bypass off→on", async () => {
    toneState.autoResolveReady = false;
    const inserts = createDefaultTrackInserts();
    inserts.reverb.bypass = false;

    const chain = createTrackInsertChain(inserts);
    await Promise.resolve();
    rejectReady(0, new Error("failed"));
    await chain.ready;

    inserts.reverb.bypass = true;
    await syncTrackInsertChain(chain, inserts);
    inserts.reverb.bypass = false;
    const retryPending = syncTrackInsertChain(chain, inserts);
    resolveReady(1);
    await retryPending;

    expect(chain.nodes.reverb).not.toBeNull();
    disposeTrackInsertChain(chain);
  });

  it("invokes the callback once per warning class within a chain", async () => {
    toneState.autoResolveReady = false;
    const callbackMessages: string[] = [];
    const inserts = createDefaultTrackInserts();
    inserts.reverb.bypass = false;
    const options = {
      onInsertWarning: (warning: { message: string }) => callbackMessages.push(warning.message),
    };

    const chain = createTrackInsertChain(inserts, options);

    rejectReady(0, new Error("reverb failed"));
    await chain.ready;

    toneState.eqConstructorReject = true;
    inserts.reverb.bypass = true;
    inserts.eq.bypass = false;
    await syncTrackInsertChain(chain, inserts, options);

    expect(chain.warnings.length).toBeGreaterThanOrEqual(2);
    expect(callbackMessages.length).toBe(2);
    disposeTrackInsertChain(chain);
  });

  it("reports the same failure class for each affected track chain", () => {
    toneState.eqConstructorReject = true;
    const inserts = createDefaultTrackInserts();
    inserts.eq.bypass = false;
    const warnings: string[] = [];

    const first = createTrackInsertChain(inserts, {
      onInsertWarning: (warning) => warnings.push(`first:${warning.slot}`),
    });
    const second = createTrackInsertChain(inserts, {
      onInsertWarning: (warning) => warnings.push(`second:${warning.slot}`),
    });

    expect(warnings).toEqual(["first:eq", "second:eq"]);
    disposeTrackInsertChain(first);
    disposeTrackInsertChain(second);
  });

  it("degrades constructor failures per slot without breaking chain", () => {
    toneState.reverbConstructorReject = true;
    const inserts = createDefaultTrackInserts();
    inserts.reverb.bypass = false;
    inserts.eq.bypass = false;

    const chain = createTrackInsertChain(inserts);
    expect(chain.nodes.reverb).toBeNull();
    expect(sequentialPathFromInput(chain)).toEqual(["Gain", "EQ3", "Gain"]);
    expect(chain.degradedSlots.has("reverb")).toBe(true);
    disposeTrackInsertChain(chain);
  });

  it("wireChain helper connects in strict order", () => {
    const input = new Tone.Gain(1);
    const output = new Tone.Gain(1);
    const eq = new Tone.EQ3({ low: 0, mid: 0, high: 0 });
    const compressor = new Tone.Compressor({
      threshold: 0,
      ratio: 1,
      attack: 0.01,
      release: 0.2,
      knee: 6,
    });

    wireChain(input, output, { eq, compressor, sidechainDucker: null, reverb: null });

    expect(hasEdge(input, eq)).toBe(true);
    expect(hasEdge(eq, compressor)).toBe(true);
    expect(hasEdge(compressor, output)).toBe(true);
    expect(hasEdge(input, output)).toBe(false);
  });
});

describe("reverb tail extension", () => {
  it("returns zero for bypassed or dry reverbs", () => {
    const inserts = createDefaultTrackInserts();
    expect(computeReverbTailExtensionSeconds(inserts)).toBe(0);

    inserts.reverb.bypass = false;
    inserts.reverb.wet = 0;
    expect(computeReverbTailExtensionSeconds(inserts)).toBe(0);
  });

  it("extends exactly by preDelay plus decay (Tone IR length bound)", () => {
    const inserts = createDefaultTrackInserts();
    inserts.reverb.bypass = false;
    inserts.reverb.wet = 0.3;
    inserts.reverb.preDelaySeconds = 0.02;
    inserts.reverb.decaySeconds = 1.5;
    const extension = computeReverbTailExtensionSeconds(inserts);
    expect(extension).toBeCloseTo(1.52, 5);
    expect(extension).toBe(inserts.reverb.preDelaySeconds + inserts.reverb.decaySeconds);
    expect(
      computeMaxReverbTailExtensionSeconds([createDefaultTrackInserts(), inserts]),
    ).toBeCloseTo(1.52, 5);
  });
});

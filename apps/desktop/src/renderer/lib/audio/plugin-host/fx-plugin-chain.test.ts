import { beforeEach, describe, expect, it, vi } from "vitest";

const toneState = {
  connects: [] as Array<{ from: string; to: string }>,
  nextId: 0,
};

function toneId(prefix: string): string {
  toneState.nextId += 1;
  return `${prefix}-${toneState.nextId}`;
}

vi.mock("tone", () => {
  class FakeGain {
    id = toneId("Gain");
    connect(node: { id: string }) {
      toneState.connects.push({ from: this.id, to: node.id });
      return node;
    }
    disconnect() {}
    dispose() {}
  }

  class FakeFeedbackDelay {
    id = toneId("FeedbackDelay");
    delayTime = { value: 0.25 };
    feedback = { value: 0.35 };
    wet = { value: 0.35 };
    connect(node: { id: string }) {
      toneState.connects.push({ from: this.id, to: node.id });
      return node;
    }
    disconnect() {}
    dispose() {}
  }

  class FakeChorus {
    id = toneId("Chorus");
    frequency = { value: 1.5 };
    delayTime = 4;
    depth = 0.6;
    wet = { value: 0.5 };
    start() {
      return this;
    }
    connect(node: { id: string }) {
      toneState.connects.push({ from: this.id, to: node.id });
      return node;
    }
    disconnect() {}
    dispose() {}
  }

  return {
    Gain: FakeGain,
    FeedbackDelay: FakeFeedbackDelay,
    Chorus: FakeChorus,
    Distortion: class {
      id = toneId("Distortion");
      distortion = 0.4;
      wet = { value: 1 };
      connect(node: { id: string }) {
        toneState.connects.push({ from: this.id, to: node.id });
        return node;
      }
      disconnect() {}
      dispose() {}
    },
    Phaser: class {
      id = toneId("Phaser");
      frequency = { value: 0.5 };
      octaves = 3;
      baseFrequency = 350;
      wet = { value: 0.5 };
      connect(node: { id: string }) {
        toneState.connects.push({ from: this.id, to: node.id });
        return node;
      }
      disconnect() {}
      dispose() {}
    },
    AutoFilter: class {
      id = toneId("AutoFilter");
      frequency = { value: 1 };
      baseFrequency = 200;
      octaves = 2.6;
      wet = { value: 1 };
      start() {
        return this;
      }
      connect(node: { id: string }) {
        toneState.connects.push({ from: this.id, to: node.id });
        return node;
      }
      disconnect() {}
      dispose() {}
    },
  };
});

import { createPluginRackInstance } from "@composer/desktop/shared/plugins";
import { getBuiltinPlugin } from "@composer/desktop/shared/builtin-plugins";
import {
  createFxPluginChain,
  disposeFxPluginChain,
  syncFxPluginChain,
} from "./fx-plugin-chain";

describe("fx plugin chain", () => {
  beforeEach(() => {
    toneState.connects = [];
    toneState.nextId = 0;
  });

  it("wires active plugins between input and output", () => {
    const delay = createPluginRackInstance(getBuiltinPlugin("composer.builtin.delay")!);
    const chain = createFxPluginChain([delay]);
    expect(chain.handles.size).toBe(1);
    const inputId = (chain.input as unknown as { id: string }).id;
    const outputId = (chain.output as unknown as { id: string }).id;
    expect(
      toneState.connects.some(
        (edge) => edge.from === inputId && edge.to.startsWith("FeedbackDelay-"),
      ),
    ).toBe(true);
    expect(
      toneState.connects.some(
        (edge) => edge.from.startsWith("FeedbackDelay-") && edge.to === outputId,
      ),
    ).toBe(true);
    disposeFxPluginChain(chain);
  });

  it("skips bypassed plugins and rebuilds when topology changes", () => {
    const delay = createPluginRackInstance(getBuiltinPlugin("composer.builtin.delay")!, {
      bypass: true,
    });
    const chain = createFxPluginChain([delay]);
    expect(chain.handles.size).toBe(0);
    const inputId = (chain.input as unknown as { id: string }).id;
    const outputId = (chain.output as unknown as { id: string }).id;
    expect(
      toneState.connects.some(
        (edge) => edge.from === inputId && edge.to === outputId,
      ),
    ).toBe(true);

    toneState.connects = [];
    syncFxPluginChain(chain, [{ ...delay, bypass: false }]);
    expect(chain.handles.size).toBe(1);
    expect(chain.generation).toBeGreaterThan(1);
    disposeFxPluginChain(chain);
  });
});

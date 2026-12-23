import { afterEach, describe, expect, it, vi } from "vitest";

const route = vi.hoisted(() => ({
  connects: [] as Array<{ from: string; to: string }>,
  triggers: [] as Array<{ id: string; note: string; time: number | undefined }>,
}));

vi.mock("tone", () => {
  let nodeCounter = 0;

  class MockGain {
    id = `Gain-${nodeCounter++}`;
    constructor(_gain?: number) {}
    connect(target?: { id?: string }) {
      route.connects.push({ from: this.id, to: target?.id ?? "unknown" });
      return this;
    }
    dispose() {}
  }

  class MockSynth {
    id = `Synth-${nodeCounter++}`;
    volume = { value: 0 };
    constructor(_options?: unknown) {}
    connect(target?: { id?: string }) {
      route.connects.push({ from: this.id, to: target?.id ?? "unknown" });
      return this;
    }
    triggerAttackRelease(note: string, _duration: string, time?: number) {
      route.triggers.push({ id: this.id, note, time });
    }
    dispose() {}
  }

  return { Gain: MockGain, Synth: MockSynth };
});

import * as Tone from "tone";
import {
  disposeMetronomeClickBus,
  prepareMetronomeClickBus,
  triggerMetronomeClick,
} from "./metronome-click";

describe("metronome click bus", () => {
  afterEach(() => {
    disposeMetronomeClickBus();
    route.connects.length = 0;
    route.triggers.length = 0;
  });

  it("sends the click straight to the given destination, once", () => {
    const destination = new Tone.Gain() as Tone.Gain & { id: string };
    prepareMetronomeClickBus(destination);
    prepareMetronomeClickBus(destination);

    const outputEdges = route.connects.filter((edge) => edge.to === destination.id);
    expect(outputEdges).toHaveLength(1);
    const outputId = outputEdges[0]!.from;
    const synthEdges = route.connects.filter((edge) => edge.from.startsWith("Synth-"));
    expect(synthEdges).toHaveLength(2);
    expect(synthEdges.every((edge) => edge.to === outputId)).toBe(true);
  });

  it("plays a higher accent on beat 1 and a quieter pulse on the other beats", () => {
    prepareMetronomeClickBus(new Tone.Gain());
    triggerMetronomeClick(0.5, true);
    triggerMetronomeClick(1, false);

    expect(route.triggers.map((trigger) => trigger.note)).toEqual(["A5", "E5"]);
    expect(route.triggers[0]?.time).toBe(0.5);
    expect(route.triggers[1]?.id).not.toBe(route.triggers[0]?.id);
  });
});

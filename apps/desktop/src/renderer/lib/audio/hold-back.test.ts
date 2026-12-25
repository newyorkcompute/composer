import { afterEach, beforeEach, expect, it, vi } from "vitest";

const lines = vi.hoisted(() => [] as string[]);

vi.mock("tone", () => {
  class Node {
    gain = {
      linearRampTo: (value: number, _seconds: number, at: number) => {
        lines.push(`to ${value} at ${at}`);
      },
    };
    connect() {}
    disconnect() {}
    dispose() {}
  }
  return {
    Gain: Node,
    Delay: class extends Node {
      constructor(seconds: number) {
        super();
        lines.push(`delay ${seconds}`);
      }
      dispose() {
        lines.push("disposed");
      }
    },
    immediate: () => 0,
  };
});

import { HoldBack } from "./hold-back";

beforeEach(() => {
  lines.length = 0;
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it("starts with its first wait at once, so an export needs no fade", () => {
  const holdBack = new HoldBack();
  holdBack.set(0.006);
  holdBack.set(0.006);
  expect(lines).toEqual(["delay 0.006"]);
});

it("fades a new wait in once sound comes through it, then lets go of the old one", () => {
  const holdBack = new HoldBack();
  holdBack.set(0.006);
  holdBack.set(0.012);
  expect(lines).toEqual(["delay 0.006", "delay 0.012", "to 1 at 0.012", "to 0 at 0.012"]);
  vi.runAllTimers();
  expect(lines.at(-1)).toBe("disposed");
});

it("lets go of everything when disposed in a fade", () => {
  const holdBack = new HoldBack();
  holdBack.set(0.006);
  holdBack.set(0.012);
  holdBack.dispose();
  expect(lines.filter((line) => line === "disposed")).toHaveLength(2);
  expect(vi.getTimerCount()).toBe(0);
});

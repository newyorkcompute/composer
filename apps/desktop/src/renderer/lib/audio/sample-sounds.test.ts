import { describe, expect, it } from "vitest";
import { cutChannel } from "./sample-sounds";

const RATE = 10_000;
const ones = new Float32Array(RATE).fill(1);

describe("cutChannel", () => {
  it("fades where it cuts into the sound, but not at the ends of the file", () => {
    const start = cutChannel(ones, RATE, { startSeconds: 0, endSeconds: 0.5 });
    expect(start).toHaveLength(RATE / 2);
    expect([start[0], start.at(-1)]).toEqual([1, 0]);
    const end = cutChannel(ones, RATE, { startSeconds: 0.5, endSeconds: 9 });
    expect(end).toHaveLength(RATE / 2);
    expect([end[0], end.at(-1)]).toEqual([0, 1]);
  });

  it("plays the part backwards when it is reversed", () => {
    const ramp = Float32Array.from({ length: RATE }, (_, frame) => frame);
    const part = cutChannel(ramp, RATE, { startSeconds: 0.2, endSeconds: 0.4, isReversed: true });
    expect(part[RATE / 10]).toBe(2999);
    expect(part[RATE / 10 + 1]).toBe(2998);
  });
});

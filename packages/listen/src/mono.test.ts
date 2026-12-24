import { describe, expect, it } from "vitest";
import { downsampleMono, mergeChannelsToMono } from "./mono";

describe("mergeChannelsToMono", () => {
  it("averages stereo channels sample-by-sample", () => {
    const left = new Float32Array([0, 1, 0.5]);
    const right = new Float32Array([0, 0.5, 1]);
    expect(Array.from(mergeChannelsToMono([left, right]))).toEqual([0, 0.75, 0.75]);
  });

  it("returns empty mono for empty channel lists", () => {
    expect(mergeChannelsToMono([]).length).toBe(0);
    expect(mergeChannelsToMono([new Float32Array(0)]).length).toBe(0);
  });
});

describe("downsampleMono", () => {
  it("uses box averaging instead of nearest-neighbor pick", () => {
    const mono = new Float32Array([1, 0, 1, 0, 1, 0, 1, 0]);
    const down = downsampleMono(mono, 8, 2);
    expect(down.length).toBe(2);
    expect(down[0]).toBeCloseTo(0.5, 5);
    expect(down[1]).toBeCloseTo(0.5, 5);
  });
});

import { describe, expect, it } from "vitest";
import { addTap, TAP_PAUSE_MS, tempoFromTaps } from "./tap-tempo";

const tapAt = (times: number[]) => times.reduce<number[]>(addTap, []);

describe("tap tempo", () => {
  it("needs a bar of taps", () => {
    expect(tempoFromTaps(tapAt([0, 500, 1000]))).toBeNull();
    expect(tempoFromTaps(tapAt([0, 500, 1000, 1500]))).toBe(120);
  });

  it("evens out uneven taps", () => {
    expect(tempoFromTaps(tapAt([0, 520, 985, 1510, 1990, 2500]))).toBe(120);
  });

  it("starts over after a pause", () => {
    const next = 1500 + TAP_PAUSE_MS + 1;
    expect(tapAt([0, 500, 1000, 1500, next])).toEqual([next]);
  });

  it("follows a change of speed once the old taps are forgotten", () => {
    const slow = Array.from({ length: 6 }, (_, index) => index * 1000);
    const fast = Array.from({ length: 12 }, (_, index) => 5500 + index * 500);
    expect(tempoFromTaps(tapAt([...slow, ...fast]))).toBe(120);
  });

  it("stays within the tempos a project can have", () => {
    expect(tempoFromTaps(tapAt([0, 50, 100, 150]))).toBe(300);
  });
});

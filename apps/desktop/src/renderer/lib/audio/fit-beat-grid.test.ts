import { describe, expect, it } from "vitest";

import { fitBeatGrid } from "./fit-beat-grid";

/** Hits on the given beats of every bar, up to 45 seconds. */
function play(bpm: number, beatsInBar: readonly number[], firstBeatSeconds = 0) {
  const hits: number[] = [];
  for (let bar = 0; ; bar += 1) {
    for (const beat of beatsInBar) {
      const hit = firstBeatSeconds + ((bar * 4 + beat) * 60) / bpm;
      if (hit > 45) return hits;
      // Players and hit detection are both a few milliseconds off.
      if (hit >= 0) hits.push(hit + 0.004 * Math.sin(hits.length * 7));
    }
  }
}

const SYNCOPATED = [0, 0.75, 1.5, 2.25, 3, 3.5];

describe("fitBeatGrid", () => {
  it.each([
    [122, 124],
    [84, 85],
    [120, 120],
    [120, 118.4],
  ])("finds the tempo of a part asked for at %d BPM", (asked, played) => {
    const grid = fitBeatGrid(play(played, SYNCOPATED, 0.03), asked)!;
    expect(Math.abs(grid.bpm - played)).toBeLessThan(0.05);
    expect(Math.abs(grid.firstBeatSeconds - 0.03)).toBeLessThan(0.01);
  });

  it("follows swung eighths", () => {
    const grid = fitBeatGrid(play(91, [0, 2 / 3, 1, 5 / 3, 2, 3, 11 / 3]), 90)!;
    expect(grid.bpm).toBeCloseTo(91, 1);
  });

  it("finds a first beat that is just before the audio starts", () => {
    const grid = fitBeatGrid(play(85, [0, 0.5, 1, 2, 2.5, 3], -0.078), 84)!;
    expect(grid.firstBeatSeconds).toBeCloseTo(-0.078, 2);
  });

  it("moves to the next line when the beats are there", () => {
    // Nearer to the sixteenth before it than to the beat itself.
    const grid = fitBeatGrid(play(85, [0, 1, 2, 3], 0.1), 85)!;
    expect(grid.firstBeatSeconds).toBeCloseTo(0.1, 2);
  });

  it("gives up without a steady beat, or with too few hits", () => {
    const loose = Array.from({ length: 60 }, (_, i) => i * 0.7 + 0.3 * Math.sin(i * i));
    expect(fitBeatGrid(loose, 120)).toBeNull();
    expect(fitBeatGrid([0, 0.5, 1, 1.5], 120)).toBeNull();
  });
});

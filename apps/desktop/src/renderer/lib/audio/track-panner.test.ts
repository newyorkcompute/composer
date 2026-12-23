import { describe, expect, it, vi } from "vitest";

vi.mock("tone", () => ({}));

import { stereoPanGain } from "./track-panner";

/** What StereoPannerNode makes of a stereo sound, from the Web Audio specification. */
function browserStereoPan(left: number, right: number, pan: number): [number, number] {
  const angle = ((pan <= 0 ? pan + 1 : pan) * Math.PI) / 2;
  return pan <= 0
    ? [left + right * Math.cos(angle), right * Math.sin(angle)]
    : [left * Math.cos(angle), right + left * Math.sin(angle)];
}

function panned(left: number, right: number, pan: number): [number, number] {
  const gain = stereoPanGain(pan);
  const [outLeft, outRight] = browserStereoPan(left, right, pan);
  return [outLeft * gain, outRight * gain];
}

describe("stereoPanGain", () => {
  it.each([-1, -0.7, -0.25, 0, 0.1, 0.5, 1])(
    "keeps a centered sound at the level of a mono clip, at pan %s",
    (pan) => {
      const [left, right] = panned(1, 1, pan);
      const angle = ((pan + 1) * Math.PI) / 4;
      expect(left).toBeCloseTo(Math.cos(angle), 10);
      expect(right).toBeCloseTo(Math.sin(angle), 10);
    },
  );

  it("keeps the sides apart at the center, and loses neither when panned all the way", () => {
    expect(panned(1, 0, 0)).toEqual([expect.closeTo(Math.SQRT1_2), 0]);
    expect(panned(1, 0, 1)).toEqual([expect.closeTo(0), expect.closeTo(0.5)]);
    expect(panned(0, 1, 1)).toEqual([expect.closeTo(0), expect.closeTo(0.5)]);
  });
});

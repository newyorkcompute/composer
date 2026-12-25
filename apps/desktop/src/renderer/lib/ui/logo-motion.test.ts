import { describe, expect, it } from "vitest";
import { LOGO_SLICES, LogoMotion, logoSlicePath } from "./logo-motion";

const bands = (level: number) => new Array<number>(LOGO_SLICES).fill(level);
const play = (motion: LogoMotion, levels: number[] | null, frames: number) => {
  for (let frame = 0; frame < frames; frame += 1) motion.advance(levels, 16);
};

describe("LogoMotion", () => {
  it("makes the slice of a loud band longer than the slice of a band gone quiet", () => {
    const motion = new LogoMotion();
    play(motion, bands(-20), 20);
    const lowOnly = bands(-60);
    lowOnly[0] = -20;
    play(motion, lowOnly, 60);
    expect(motion.lengths[0]).toBeGreaterThan(1.2);
    expect(motion.lengths[1]).toBeLessThan(0.5);
  });

  it("moves as much for a quiet mix as for a loud one", () => {
    const [quiet, loud] = [-50, -10].map((level) => {
      const motion = new LogoMotion();
      play(motion, bands(level), 60);
      return motion.lengths[0]!;
    });
    expect(quiet).toBeCloseTo(loud!);
  });

  it.each([
    ["playback stops", null],
    ["the song goes silent", bands(-Infinity)],
  ])("settles into the even C when %s, then reports rest", (_, levels) => {
    const motion = new LogoMotion();
    play(motion, bands(-20), 20);
    expect(motion.advance(levels, 16)).toBe(true);
    play(motion, levels, 120);
    expect(motion.lengths).toEqual(bands(1));
    expect(motion.advance(levels, 16)).toBe(false);
  });
});

describe("logoSlicePath", () => {
  it("leaves the inside of the C where it is when a slice grows", () => {
    const [short, long] = [0.5, 1.2].map((length) => logoSlicePath(3, length));
    expect(short).not.toBe(long);
    expect(short!.split("L")[0]).toBe(long!.split("L")[0]);
  });
});

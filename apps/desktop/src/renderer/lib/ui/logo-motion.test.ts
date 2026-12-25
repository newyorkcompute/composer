import { describe, expect, it } from "vitest";
import { LOGO_SLICES, LogoMotion } from "./logo-motion";

const bands = (level: number) => new Array<number>(LOGO_SLICES).fill(level);
const play = (motion: LogoMotion, levels: number[] | null, frames: number) => {
  for (let frame = 0; frame < frames; frame += 1) motion.advance(levels, 16);
};

describe("LogoMotion", () => {
  it("lights the slice of a loud band and dims the slice of a band gone quiet", () => {
    const motion = new LogoMotion();
    play(motion, bands(-20), 20);
    const lowOnly = bands(-60);
    lowOnly[0] = -20;
    play(motion, lowOnly, 60);
    expect(motion.lights[0]).toBeGreaterThan(0.95);
    expect(motion.lights[1]).toBeLessThan(0.3);
  });

  it("lights up as much for a quiet mix as for a loud one", () => {
    const [quiet, loud] = [-50, -10].map((level) => {
      const motion = new LogoMotion();
      play(motion, bands(level), 60);
      return motion.lights[0]!;
    });
    expect(quiet).toBeCloseTo(loud!);
  });

  it("lights up for a quiet song played after a loud one", () => {
    const motion = new LogoMotion();
    play(motion, bands(-10), 20);
    play(motion, null, 120);
    play(motion, bands(-50), 20);
    expect(motion.lights[0]).toBeGreaterThan(0.95);
  });

  it.each([
    ["playback stops", null],
    ["the song goes silent", bands(-Infinity)],
  ])("lights every slice again when %s, then reports rest", (_, levels) => {
    const motion = new LogoMotion();
    play(motion, bands(-20), 20);
    play(motion, bands(-60), 20);
    expect(motion.advance(levels, 16)).toBe(true);
    play(motion, levels, 120);
    expect(motion.lights).toEqual(bands(1));
    expect(motion.advance(levels, 16)).toBe(false);
  });
});

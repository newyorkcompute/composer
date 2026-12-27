import { describe, expect, it } from "vitest";
import { findSoundStart } from "./sound-start";

const SAMPLE_RATE = 1_000;

function audio(...parts: { seconds: number; level: number }[]): Float32Array {
  return Float32Array.from(
    parts.flatMap(({ seconds, level }) =>
      Array.from({ length: seconds * SAMPLE_RATE }, (_, i) => (i % 2 ? -level : level)),
    ),
  );
}

describe("findSoundStart", () => {
  it("finds where the sound begins after silence", () => {
    const samples = audio({ seconds: 2, level: 0 }, { seconds: 1, level: 0.5 });
    expect(findSoundStart(samples, SAMPLE_RATE)).toBe(2);
  });

  it("counts faint noise before the sound as silence", () => {
    const samples = audio({ seconds: 2, level: 0.001 }, { seconds: 1, level: 0.5 });
    expect(findSoundStart(samples, SAMPLE_RATE)).toBe(2);
  });

  it("does not skip a quiet start", () => {
    const samples = audio({ seconds: 2, level: 0.02 }, { seconds: 1, level: 0.5 });
    expect(findSoundStart(samples, SAMPLE_RATE)).toBe(0);
  });

  it("has no answer for silence", () => {
    expect(findSoundStart(audio({ seconds: 1, level: 0 }), SAMPLE_RATE)).toBeNull();
  });
});

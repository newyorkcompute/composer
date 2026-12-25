import { describe, expect, it } from "vitest";
import { hzToPosition } from "@/lib/editor/hz-scale";
import { spectrumPath } from "./spectrum-path";

const SAMPLE_RATE = 48_000;
const BINS = 4096;

const points = (db: Float32Array) =>
  spectrumPath({ db, sampleRate: SAMPLE_RATE })
    .replace(/^M0 100L|L100 100Z$/g, "")
    .split("L")
    .map((point) => point.split(" ").map(Number) as [number, number]);

describe("spectrumPath", () => {
  it("stays on the floor in silence", () => {
    const silence = new Float32Array(BINS).fill(-Infinity);
    expect(points(silence).every(([, y]) => y === 100)).toBe(true);
  });

  it.each([100, 1000, 8000])("peaks where a %i Hz tone sits on the EQ's scale", (hz) => {
    const tone = new Float32Array(BINS).fill(-120);
    tone[Math.round(hz / (SAMPLE_RATE / 2 / BINS))] = -30;
    const [x] = points(tone).reduce((top, point) => (point[1] < top[1] ? point : top));
    expect(Math.abs(x - hzToPosition(hz))).toBeLessThan(1.5);
  });

  it("shows a tone that has complete silence around it", () => {
    const tone = new Float32Array(BINS).fill(-Infinity);
    tone[171] = -30;
    expect(Math.min(...points(tone).map(([, y]) => y))).toBeLessThan(50);
  });
});

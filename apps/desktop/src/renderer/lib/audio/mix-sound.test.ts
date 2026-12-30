import { describe, expect, it } from "vitest";
import { MIX_SAMPLE_RATE, measureMix, measureMoments, type Sides } from "./mix-sound";

function tone(hz: number, level: number, seconds = 1): Float32Array {
  return Float32Array.from(
    { length: seconds * MIX_SAMPLE_RATE },
    (_, frame) => level * Math.sin((2 * Math.PI * hz * frame) / MIX_SAMPLE_RATE),
  );
}

const levelsOf = (sides: Sides) => measureMix(sides).levels!;

describe("measureMix", () => {
  it("puts sound into the range it belongs to", () => {
    const [bass, mids, treble] = [100, 1000, 8000].map((hz) => {
      const side = tone(hz, 0.5);
      return levelsOf([side, side]);
    });
    expect(bass!.bassDb).toBeGreaterThan(Math.max(bass!.midsDb, bass!.trebleDb) + 30);
    expect(mids!.midsDb).toBeGreaterThan(Math.max(mids!.bassDb, mids!.trebleDb) + 30);
    expect(treble!.trebleDb).toBeGreaterThan(Math.max(treble!.bassDb, treble!.midsDb) + 30);
  });

  it("goes down by as much as the sound does", () => {
    const [loud, soft] = [0.5, 0.25].map((level) => levelsOf([tone(1000, level), tone(1000, level)]));
    expect(loud!.peakDb).toBeCloseTo(-6, 1);
    for (const key of ["loudnessDb", "peakDb", "midsDb"] as const) {
      expect(loud![key] - soft![key]).toBeCloseTo(6, 0);
    }
  });

  it("tells the sides apart", () => {
    const side = tone(1000, 0.5);
    expect(levelsOf([side, side])).toMatchObject({ balanceDb: 0, width: 0 });
    expect(levelsOf([tone(1000, 0.25), side])).toMatchObject({ balanceDb: 6, width: 0 });
    expect(levelsOf([side, tone(1500, 0.5)]).width).toBe(1);
    // One side alone is not wide.
    expect(levelsOf([side, new Float32Array(side.length)])).toMatchObject({ balanceDb: -60, width: 0 });
  });

  it("has no levels for silence", () => {
    expect(measureMix([new Float32Array(48_000), new Float32Array(48_000)]).levels).toBeNull();
  });
});

describe("measureMoments", () => {
  it("measures the song behind the limiter, but its peaks before", () => {
    const loud = (): Sides => [tone(1000, 2), tone(1000, 2)];
    const { song, channels } = measureMoments({ song: [loud()], channels: [[loud()]] });
    expect(song[0]!.levels!.peakDb).toBeCloseTo(6, 1);
    expect(channels[0]![0]!.levels!.loudnessDb - song[0]!.levels!.loudnessDb).toBeGreaterThan(5);
  });
});

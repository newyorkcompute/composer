import { describe, expect, it } from "vitest";
import { hasMixChanged, MIX_SAMPLE_RATE, measureMix, measureMoments, type Sides } from "./mix-sound";
import { hasChanged } from "./plugin-sound";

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

  it("splits the ranges at 250 and 4000 Hz", () => {
    const [low, high] = [220, 3500].map((hz) => levelsOf([tone(hz, 0.5), tone(hz, 0.5)]));
    expect(low!.bassDb).toBeGreaterThan(low!.midsDb + 6);
    expect(high!.midsDb).toBeGreaterThan(high!.trebleDb + 6);
  });

  it("counts sub-bass as bass, but not what is too low to hear", () => {
    const [tooLow, sub, bass] = [5, 30, 80].map((hz) => levelsOf([tone(hz, 0.5), tone(hz, 0.5)]).bassDb);
    expect(Math.abs(sub! - bass!)).toBeLessThan(1.5);
    expect(tooLow!).toBeLessThan(bass! - 15);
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

describe("hasMixChanged", () => {
  const silent = new Float32Array(MIX_SAMPLE_RATE);
  const [left, right] = [
    measureMix([tone(1000, 0.5), silent]),
    measureMix([silent, tone(1000, 0.5)]),
  ];

  it("notices that a sound went to the other side", () => {
    expect(hasMixChanged(left!, left!, right!)).toBe(true);
    expect(hasMixChanged(left!, left!, left!)).toBe(false);
  });

  it("notices one range that is turned down, but not one that is buried", () => {
    const mix = (bass: number, treble: number) => {
      const side = tone(80, bass).map((sample, at) => sample + high[at]! * treble + mids[at]!);
      return measureMix([side, side]);
    };
    const [mids, high] = [tone(1000, 0.2), tone(8000, 1)];
    const before = mix(0.3, 0.0001);
    expect(hasMixChanged(before, before, mix(0.26, 0.0001))).toBe(true);
    expect(hasMixChanged(before, before, mix(0.3, 0.0002))).toBe(false);
  });

  it("compares sounds of which one ends a sample earlier", () => {
    // Just over the edge of what is measured at once.
    const side = (hz: number, length: number) => tone(hz, 0.3).subarray(0, length);
    const [longer, other] = [side(1000, 5 * 4096 + 1), side(2000, 5 * 4096)];
    const [before, after] = [measureMix([longer, longer]), measureMix([other, other])];
    expect(hasChanged(before.heard, before.heard, after.heard)).toBe(true);
    expect(hasChanged(after.heard, after.heard, before.heard)).toBe(true);
    const same = side(1000, 5 * 4096);
    expect(hasMixChanged(before, before, measureMix([same, same]))).toBe(false);
  });

  it("doesn't count what moves by itself", () => {
    expect(hasMixChanged(left!, right!, left!)).toBe(false);
  });
});

describe("measureMoments", () => {
  it("measures the song behind the limiter, but its peaks before", () => {
    const loud = (): Sides => [tone(1000, 2), tone(1000, 2)];
    const moments = [[{ from: 0, to: MIX_SAMPLE_RATE }]];
    const { song, channels } = measureMoments({ song: loud(), channels: [loud()], moments });
    expect(song[0]!.levels!.peakDb).toBeCloseTo(6, 1);
    expect(channels[0]![0]!.levels!.loudnessDb - song[0]!.levels!.loudnessDb).toBeGreaterThan(5);
  });

  it("knows that the limiter is still turned down from just before a moment", () => {
    const burst = tone(1000, 20, 0.1);
    const quietAfter = (start: Float32Array): Sides => {
      const side = new Float32Array(burst.length + MIX_SAMPLE_RATE);
      side.set(start);
      side.set(tone(1000, 0.2), burst.length);
      return [side, side.slice()];
    };
    const moments = [[{ from: burst.length, to: burst.length + MIX_SAMPLE_RATE }]];
    const [after, alone] = [burst, new Float32Array(burst.length)].map(
      (start) => measureMoments({ song: quietAfter(start), channels: [], moments }).song[0]!.levels!,
    );
    expect(after!.loudnessDb).toBeLessThan(alone!.loudnessDb - 0.5);
    expect(after!.peakDb).toBe(alone!.peakDb);
  });
});

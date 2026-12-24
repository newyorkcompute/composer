// @vitest-environment node
// The stretcher runs once per process and leaves globals behind, so this needs its own.
import { describe, expect, it } from "vitest";
import { retimeSamples } from "./retime-samples";

const RATE = 48_000;
const at = (seconds: number) => Math.round(seconds * RATE);

/** A note that starts at full level at each of `starts`. */
function notes(starts: readonly number[], hertz: number): Float32Array {
  const samples = new Float32Array(at(3));
  for (const start of starts) {
    for (let index = 0; index < at(0.45); index += 1) {
      samples[at(start) + index] =
        0.5 * Math.exp(-index / 9000) * Math.cos((2 * Math.PI * hertz * index) / RATE);
    }
  }
  return samples;
}

const STARTS = [0.5, 1, 1.5, 2, 2.5];

describe("retimeSamples", () => {
  it("moves a hit unchanged and stretches only the sound beside it", async () => {
    const channels = [notes(STARTS, 220), notes(STARTS, 330)];
    const [left, right] = await retimeSamples({
      channels,
      sampleRate: RATE,
      hits: STARTS.map((start) => ({ at: start, to: start === 1.5 ? 1.42 : start })),
    });

    [left!, right!].forEach((moved, channel) => {
      const recorded = channels[channel]!;
      expect(moved.length).toBe(recorded.length);
      expect(moved.subarray(0, at(1.03))).toEqual(recorded.subarray(0, at(1.03)));
      expect(moved.subarray(at(2))).toEqual(recorded.subarray(at(2)));
      expect(moved.subarray(at(1.42), at(1.45))).toEqual(
        recorded.subarray(at(1.5), at(1.53)),
      );
      // Where the hit was, there is only the tail of the moved one.
      const loudest = (from: number, until: number) =>
        moved.subarray(at(from), at(until)).reduce((max, x) => Math.max(max, Math.abs(x)), 0);
      expect(loudest(1.495, 1.52)).toBeLessThan(0.4);
      expect(loudest(1.3, 1.95)).toBeLessThan(0.55);
    });
  });
});

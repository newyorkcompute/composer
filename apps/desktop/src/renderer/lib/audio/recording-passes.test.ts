import { describe, expect, it } from "vitest";
import {
  cameRound,
  mergePasses,
  notesByPass,
  recordingPasses,
  type RecordingSpan,
} from "./recording-passes";

/** At 120 BPM a beat is half a second, and this cycle 4 seconds. */
const cycle = { startBeat: 8, endBeat: 16 };

function span(from: number, until: number, elapsedMs = (until - from) * 500): RecordingSpan {
  const at = (unwrappedBeat: number, heardAtMs: number) => ({
    beat: unwrappedBeat,
    unwrappedBeat,
    heardAtMs,
  });
  return {
    start: at(from, 1000),
    end: at(until, 1000 + elapsedMs),
    cycle,
    tempo: 120,
    beatsPerBar: 4,
  };
}

describe("recordingPasses", () => {
  it("finds where each time round the cycle was heard", () => {
    expect(recordingPasses(span(8, 24))).toEqual([
      { unwrappedStartBeat: 8, startMs: 1000, endMs: 5000, isWhole: true },
      { unwrappedStartBeat: 16, startMs: 5000, endMs: 9000, isWhole: true },
    ]);
  });

  it("drops what was recorded while reaching for Stop, but keeps a cut-short take", () => {
    const starts = (recorded: RecordingSpan) =>
      recordingPasses(recorded)?.map(({ unwrappedStartBeat, isWhole }) => [
        unwrappedStartBeat,
        isWhole,
      ]);
    expect(starts(span(8, 19))).toEqual([[8, true]]);
    expect(starts(span(8, 21))).toEqual([[8, true], [16, false]]);
    // Joined in the middle of the first pass.
    expect(starts(span(14, 24))).toEqual([[16, true]]);
    // Nothing is a bar long, so the longest is all there is.
    expect(starts(span(14, 17))).toEqual([[8, false]]);
  });

  it("follows the clock when it drifts from the song", () => {
    const passes = recordingPasses(span(8, 808, 400_100))!;
    expect(passes).toHaveLength(100);
    expect(passes[99]!.endMs).toBeCloseTo(401_100);
  });

  it("gives up when the song jumped or changed tempo", () => {
    expect(recordingPasses(span(8, 24, 12_000))).toBeNull();
    expect(recordingPasses(span(24, 10, 5_000))).toBeNull();
  });

  it("knows whether the cycle came round", () => {
    expect(cameRound(span(8, 15))).toBe(false);
    expect(cameRound(span(14, 17))).toBe(true);
  });
});

describe("notesByPass", () => {
  const note = (startBeat: number, durationBeats: number) => ({
    id: `n${startBeat}`,
    pitch: 60,
    startBeat,
    durationBeats,
    velocity: 90,
  });
  const passes = recordingPasses(span(8, 24))!;
  const timing = (notes: ReturnType<typeof note>[]) =>
    notesByPass(notes, passes, cycle).map((take) =>
      take.map(({ startBeat, durationBeats }) => [startBeat, durationBeats]),
    );

  it("moves notes into the cycle and ends them with their pass", () => {
    expect(timing([note(9, 1), note(17, 1), note(22, 4)])).toEqual([
      [[9, 1]],
      [[9, 1], [14, 2]],
    ]);
    expect(timing([note(15, 2)])).toEqual([[[15, 1]], []]);
  });

  it("gives a note played just ahead of the first beat to the pass it starts", () => {
    expect(timing([note(15.9, 1.1)])).toEqual([[], [[8, 1]]]);
    // Short enough to be the last note of its own pass.
    expect(timing([note(15.9, 0.0625)])).toEqual([[[15.9, 0.0625]], []]);
  });

  it("lays the passes over each other when they cannot be told apart", () => {
    expect(mergePasses([note(9, 1), note(17, 1)], cycle)).toMatchObject([
      { startBeat: 9 },
      { startBeat: 9 },
    ]);
    expect(mergePasses([note(17, 1)], null)).toMatchObject([{ startBeat: 17 }]);
  });
});

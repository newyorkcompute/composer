import { describe, expect, it } from "vitest";
import { findNotes, roundToKey } from "./pitch-notes";
import { PITCH_FRAME_SECONDS } from "./pitch-track";

/** A track with one frame for each pitch, where null has none. */
function track(pitches: readonly (number | null)[], loudnessDb = pitches.map(() => -20)) {
  return {
    pitches: Float32Array.from(pitches, (pitch) => pitch ?? 60),
    confidences: Float32Array.from(pitches, (pitch) => (pitch === null ? 0.02 : 0.98)),
    loudnessDb: Float32Array.from(loudnessDb),
  };
}
const held = <T,>(value: T, frames: number): T[] => Array.from({ length: frames }, () => value);
const melody = (...pitches: number[]) =>
  pitches.map((pitch, index) => ({ startSeconds: index, endSeconds: index + 0.5, pitch }));

describe("findNotes", () => {
  it("splits at a new pitch and at a gap", () => {
    const notes = findNotes(
      track([...held(60, 20), ...held(64, 20), ...held(null, 10), ...held(64, 20)]),
    );
    expect(
      notes.map(({ startSeconds, endSeconds, pitch }) => [
        Math.round(startSeconds / PITCH_FRAME_SECONDS),
        Math.round(endSeconds / PITCH_FRAME_SECONDS),
        pitch,
      ]),
    ).toEqual([
      [0, 20, 60],
      [20, 40, 64],
      [50, 70, 64],
    ]);
  });

  it("keeps one note through a short slip", () => {
    expect(findNotes(track([...held(60, 20), 62, 62, ...held(60, 20)]))).toHaveLength(1);
  });

  it("splits a repeated note where it gets quiet", () => {
    const loudness = [...held(-20, 20), -45, -50, -45, ...held(-20, 20)];
    expect(findNotes(track(held(60, 43), loudness))).toHaveLength(2);
  });
});

describe("roundToKey", () => {
  it("keeps the tune of someone who hums between the keys", () => {
    const tune = [60, 62, 64, 65, 67, 69, 71, 72];
    const pitches = roundToKey(melody(...tune.map((pitch) => pitch + 0.4))).map(
      ({ pitch }) => pitch,
    );
    expect(pitches.map((pitch) => pitch - pitches[0]!)).toEqual(tune.map((p) => p - 60));
  });

  it("leans toward the key for a note between two, but keeps a clear one outside it", () => {
    const scale = [60, 62, 64, 65, 67, 69, 71, 72];
    expect(roundToKey(melody(...scale, 64.55)).at(-1)!.pitch).toBe(65);
    expect(roundToKey(melody(...scale, 66.45)).at(-1)!.pitch).toBe(67);
    expect(roundToKey(melody(...scale, 66)).at(-1)!.pitch).toBe(66);
  });
});

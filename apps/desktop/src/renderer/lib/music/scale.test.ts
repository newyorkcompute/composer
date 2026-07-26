import { describe, expect, it } from "vitest";
import {
  isPitchInScale,
  nearestScalePitch,
  noteNameToMidi,
  scaleDegreeToMidi,
  triadPitches,
} from "./scale";

describe("noteNameToMidi", () => {
  it("maps note names to MIDI pitch numbers", () => {
    expect(noteNameToMidi("C", 4)).toBe(60);
    expect(noteNameToMidi("A", 4)).toBe(69);
    expect(noteNameToMidi("F#", 3)).toBe(54);
  });
});

describe("scaleDegreeToMidi", () => {
  it("returns diatonic pitches for scale degrees", () => {
    expect(scaleDegreeToMidi("C", "major", 0, 4)).toBe(60);
    expect(scaleDegreeToMidi("C", "major", 2, 4)).toBe(64);
    expect(scaleDegreeToMidi("A", "naturalMinor", 0, 4)).toBe(69);
    expect(scaleDegreeToMidi("A", "naturalMinor", 5, 4)).toBe(77);
  });

  it("wraps degrees across octaves", () => {
    expect(scaleDegreeToMidi("C", "major", 7, 4)).toBe(72);
  });
});

describe("isPitchInScale", () => {
  it("detects pitches inside C major and A natural minor", () => {
    expect(isPitchInScale(60, "C", "major")).toBe(true);
    expect(isPitchInScale(61, "C", "major")).toBe(false);
    expect(isPitchInScale(57, "A", "naturalMinor")).toBe(true);
    expect(isPitchInScale(58, "A", "naturalMinor")).toBe(false);
  });
});

describe("nearestScalePitch", () => {
  it("returns the same pitch when already in scale", () => {
    expect(nearestScalePitch(64, "C", "major")).toBe(64);
  });

  it("snaps chromatic pitches to the nearest scale tone", () => {
    expect(nearestScalePitch(61, "C", "major")).toBe(62);
    expect(nearestScalePitch(63, "C", "major")).toBe(64);
  });
});

describe("triadPitches", () => {
  it("returns root, third, and fifth for C major I", () => {
    expect(triadPitches("C", "major", 0, 4)).toEqual([60, 64, 67]);
  });

  it("returns a minor triad in A natural minor", () => {
    expect(triadPitches("A", "naturalMinor", 0, 4)).toEqual([69, 72, 76]);
  });
});

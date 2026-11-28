import { describe, expect, it } from "vitest";
import { KEY_TO_FIFTHS, keySignatureFifths, midiPitchToSpelling } from "./pitch-spelling";

describe("pitch-spelling", () => {
  it("maps major keys to MusicXML fifths", () => {
    expect(KEY_TO_FIFTHS.C).toBe(0);
    expect(KEY_TO_FIFTHS.G).toBe(1);
    expect(KEY_TO_FIFTHS.F).toBe(-1);
    expect(KEY_TO_FIFTHS["F#"]).toBe(6);
  });

  it("uses relative major fifths for natural minor", () => {
    expect(keySignatureFifths("A", "naturalMinor")).toBe(0);
    expect(keySignatureFifths("E", "naturalMinor")).toBe(1);
  });

  it("uses tonic major fifths for other modes", () => {
    expect(keySignatureFifths("D", "dorian")).toBe(KEY_TO_FIFTHS.D);
  });

  it("spells with sharps in sharp keys", () => {
    expect(midiPitchToSpelling(66, "F#", "major")).toEqual({
      step: "F",
      alter: 1,
      octave: 4,
    });
  });

  it("spells with flats in flat keys", () => {
    expect(midiPitchToSpelling(70, "F", "major")).toEqual({
      step: "B",
      alter: -1,
      octave: 4,
    });
  });
});
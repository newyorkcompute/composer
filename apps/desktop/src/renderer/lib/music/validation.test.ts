import { describe, expect, it } from "vitest";
import type { MidiNote } from "@/lib/project";
import {
  assertValidNotes,
  clampPitch,
  clampVelocity,
  isValidMidiNote,
  validateMidiNote,
} from "./validation";

const validNote: MidiNote = {
  id: "n1",
  pitch: 60,
  startBeat: 0,
  durationBeats: 1,
  velocity: 100,
};

describe("validateMidiNote", () => {
  it("returns no errors for a valid note", () => {
    expect(validateMidiNote(validNote)).toEqual([]);
    expect(isValidMidiNote(validNote)).toBe(true);
  });

  it("reports pitch, timing, and velocity violations", () => {
    const errors = validateMidiNote({
      ...validNote,
      pitch: 200,
      startBeat: -1,
      durationBeats: 0,
      velocity: 0,
    });

    expect(errors.map((error) => error.field)).toEqual([
      "pitch",
      "startBeat",
      "durationBeats",
      "velocity",
    ]);
    expect(isValidMidiNote({ ...validNote, pitch: 200 })).toBe(false);
  });
});

describe("assertValidNotes", () => {
  it("passes for valid notes", () => {
    expect(() => assertValidNotes([validNote])).not.toThrow();
  });

  it("throws with note id and messages for invalid notes", () => {
    expect(() =>
      assertValidNotes([{ ...validNote, id: "bad-note", pitch: -5 }]),
    ).toThrow(/Invalid MIDI note bad-note/i);
  });
});

describe("clampPitch", () => {
  it("clamps and rounds pitch to the MIDI range", () => {
    expect(clampPitch(-10)).toBe(0);
    expect(clampPitch(60.4)).toBe(60);
    expect(clampPitch(200)).toBe(127);
  });
});

describe("clampVelocity", () => {
  it("clamps and rounds velocity to the MIDI range", () => {
    expect(clampVelocity(0)).toBe(1);
    expect(clampVelocity(64.6)).toBe(65);
    expect(clampVelocity(200)).toBe(127);
  });
});

import { describe, expect, it } from "vitest";
import {
  PIANO_HIGH_PITCH,
  PIANO_LOW_PITCH,
  PIANO_ROW_HEIGHT,
  centeredPianoScrollTop,
  cNoteLabel,
  clampPitch,
  isBlackKey,
  midiNoteName,
  midiPitchLabel,
  pitchRangeLabel,
  pitchToRowIndex,
  pitchToY,
  pointToPitch,
  projectBeatToClipBeat,
  rowIndexToPitch,
} from "./piano-roll";

describe("piano-roll helpers", () => {
  it("maps pitches to row indices with highest pitch at row 0", () => {
    expect(pitchToRowIndex(127)).toBe(0);
    expect(pitchToRowIndex(60)).toBe(67);
    expect(pitchToRowIndex(0)).toBe(127);
    expect(rowIndexToPitch(0)).toBe(127);
    expect(rowIndexToPitch(127)).toBe(0);
  });

  it("converts pitch to Y and back via pointToPitch", () => {
    expect(pitchToY(60)).toBe(67 * PIANO_ROW_HEIGHT);
    expect(pointToPitch(67 * PIANO_ROW_HEIGHT + 6)).toBe(60);
    expect(pointToPitch(0)).toBe(127);
    expect(pointToPitch(127 * PIANO_ROW_HEIGHT)).toBe(0);
  });

  it("clamps pitches to the piano roll range", () => {
    expect(clampPitch(-1)).toBe(PIANO_LOW_PITCH);
    expect(clampPitch(128)).toBe(PIANO_HIGH_PITCH);
    expect(clampPitch(60)).toBe(60);
  });

  it("detects black keys", () => {
    expect(isBlackKey(61)).toBe(true); // C#4
    expect(isBlackKey(60)).toBe(false); // C4
    expect(isBlackKey(64)).toBe(false); // E4
    expect(isBlackKey(63)).toBe(true); // D#4
  });

  it("labels C notes with their octave", () => {
    expect(cNoteLabel(0)).toBe("C-1");
    expect(cNoteLabel(36)).toBe("C2");
    expect(cNoteLabel(60)).toBe("C4");
    expect(cNoteLabel(84)).toBe("C6");
    expect(cNoteLabel(61)).toBeNull();
  });

  it("returns MIDI note names", () => {
    expect(midiNoteName(60)).toBe("C");
    expect(midiNoteName(61)).toBe("C#");
    expect(midiNoteName(67)).toBe("G");
    expect(midiPitchLabel(33)).toBe("A1");
    expect(midiPitchLabel(127)).toBe("G9");
  });

  it("formats the pitch range label", () => {
    expect(pitchRangeLabel()).toBe("C-1–G9");
  });

  it("converts the project playhead to clip-local time within clip bounds", () => {
    expect(projectBeatToClipBeat(32, 32, 16)).toBe(0);
    expect(projectBeatToClipBeat(40, 32, 16)).toBe(8);
    expect(projectBeatToClipBeat(48, 32, 16)).toBe(16);
    expect(projectBeatToClipBeat(31.99, 32, 16)).toBeNull();
    expect(projectBeatToClipBeat(48.01, 32, 16)).toBeNull();
  });

  it("centers pitches without scrolling beyond the roll", () => {
    expect(centeredPianoScrollTop(127, 160)).toBe(0);
    expect(centeredPianoScrollTop(60, 160)).toBe(797.5);
    expect(centeredPianoScrollTop(0, 160)).toBe(1504);
  });
});

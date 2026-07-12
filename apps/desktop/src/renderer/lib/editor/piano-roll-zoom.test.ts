import { describe, expect, it } from "vitest";
import {
  clampPianoPixelsPerBeat,
  clampPianoRowHeight,
  computeHorizontalZoomScroll,
  computeVerticalZoomScroll,
  DEFAULT_PIANO_PIXELS_PER_BEAT,
  DEFAULT_PIANO_ROW_HEIGHT,
  MAX_PIANO_PIXELS_PER_BEAT,
  MAX_PIANO_ROW_HEIGHT,
  MIN_PIANO_PIXELS_PER_BEAT,
  MIN_PIANO_ROW_HEIGHT,
  pianoHorizontalZoomPercent,
  pianoVerticalZoomPercent,
  pianoWheelZoomPixelsPerBeat,
  pianoWheelZoomRowHeight,
  stepPianoHorizontalZoom,
  stepPianoVerticalZoom,
} from "./piano-roll-zoom";

describe("clampPianoPixelsPerBeat", () => {
  it("clamps to the piano roll horizontal range", () => {
    expect(clampPianoPixelsPerBeat(8)).toBe(MIN_PIANO_PIXELS_PER_BEAT);
    expect(clampPianoPixelsPerBeat(24)).toBe(24);
    expect(clampPianoPixelsPerBeat(120)).toBe(MAX_PIANO_PIXELS_PER_BEAT);
  });
});

describe("clampPianoRowHeight", () => {
  it("clamps to the piano roll vertical range", () => {
    expect(clampPianoRowHeight(4)).toBe(MIN_PIANO_ROW_HEIGHT);
    expect(clampPianoRowHeight(13)).toBe(13);
    expect(clampPianoRowHeight(40)).toBe(MAX_PIANO_ROW_HEIGHT);
  });
});

describe("piano zoom percentages", () => {
  it("returns percentage relative to piano defaults", () => {
    expect(pianoHorizontalZoomPercent(DEFAULT_PIANO_PIXELS_PER_BEAT)).toBe(100);
    expect(pianoHorizontalZoomPercent(48)).toBe(200);
    expect(pianoVerticalZoomPercent(DEFAULT_PIANO_ROW_HEIGHT)).toBe(100);
    expect(pianoVerticalZoomPercent(26)).toBe(200);
  });
});

describe("stepPianoHorizontalZoom", () => {
  it("steps within piano bounds", () => {
    expect(stepPianoHorizontalZoom(24, "in")).toBeGreaterThan(24);
    expect(stepPianoHorizontalZoom(12, "out")).toBe(12);
    expect(stepPianoHorizontalZoom(96, "in")).toBe(96);
  });
});

describe("stepPianoVerticalZoom", () => {
  it("steps within piano bounds", () => {
    expect(stepPianoVerticalZoom(13, "in")).toBeGreaterThan(13);
    expect(stepPianoVerticalZoom(8, "out")).toBe(8);
    expect(stepPianoVerticalZoom(26, "in")).toBe(26);
  });
});

describe("pianoWheelZoomPixelsPerBeat", () => {
  it("zooms in and out from wheel delta", () => {
    expect(pianoWheelZoomPixelsPerBeat(24, -1)).toBeGreaterThan(24);
    expect(pianoWheelZoomPixelsPerBeat(24, 1)).toBeLessThan(24);
    expect(pianoWheelZoomPixelsPerBeat(12, 1)).toBe(12);
    expect(pianoWheelZoomPixelsPerBeat(96, -1)).toBe(96);
  });
});

describe("pianoWheelZoomRowHeight", () => {
  it("zooms in and out from wheel delta", () => {
    expect(pianoWheelZoomRowHeight(13, -1)).toBeGreaterThan(13);
    expect(pianoWheelZoomRowHeight(13, 1)).toBeLessThan(13);
    expect(pianoWheelZoomRowHeight(8, 1)).toBe(8);
    expect(pianoWheelZoomRowHeight(26, -1)).toBe(26);
  });
});

describe("piano roll zoom scroll anchoring", () => {
  it("reuses horizontal anchoring under the cursor", () => {
    expect(computeHorizontalZoomScroll(60, 40, 24, 48)).toBe(160);
  });

  it("reuses vertical anchoring under the cursor", () => {
    expect(computeVerticalZoomScroll(80, 20, 13, 26)).toBe(180);
  });
});

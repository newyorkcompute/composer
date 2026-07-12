import { describe, expect, it } from "vitest";
import {
  barToPx,
  beatToPx,
  clampBeat,
  clampPixelsPerBeat,
  clampTrackRowHeight,
  computeHorizontalZoomScroll,
  computeVerticalZoomScroll,
  DEFAULT_PIXELS_PER_BEAT,
  DEFAULT_TRACK_ROW_HEIGHT,
  formatSeekAriaValue,
  MAX_PIXELS_PER_BEAT,
  MAX_TRACK_ROW_HEIGHT,
  MIN_PIXELS_PER_BEAT,
  MIN_TRACK_ROW_HEIGHT,
  pointerToSeekBeat,
  pointerXToContentPx,
  pxToBeat,
  stepSeekBeat,
  stepZoom,
  zoomPercent,
} from "./zoom";

describe("clampPixelsPerBeat", () => {
  it("clamps to the usable horizontal range", () => {
    expect(clampPixelsPerBeat(4)).toBe(MIN_PIXELS_PER_BEAT);
    expect(clampPixelsPerBeat(24)).toBe(24);
    expect(clampPixelsPerBeat(100)).toBe(MAX_PIXELS_PER_BEAT);
  });
});

describe("clampTrackRowHeight", () => {
  it("clamps to the usable vertical range", () => {
    expect(clampTrackRowHeight(20)).toBe(MIN_TRACK_ROW_HEIGHT);
    expect(clampTrackRowHeight(56)).toBe(56);
    expect(clampTrackRowHeight(120)).toBe(MAX_TRACK_ROW_HEIGHT);
  });
});

describe("beat/px conversions", () => {
  it("converts beats and pixels symmetrically", () => {
    expect(beatToPx(4, 24)).toBe(96);
    expect(pxToBeat(96, 24)).toBe(4);
    expect(barToPx(2, 4, 24)).toBe(192);
  });

  it("uses the scrolled content rect for pointer position", () => {
    expect(pointerXToContentPx(200, -280)).toBe(480);
    expect(pxToBeat(pointerXToContentPx(200, -280), 24)).toBe(20);
  });
});

describe("zoomPercent", () => {
  it("returns percentage relative to baseline", () => {
    expect(zoomPercent(24, DEFAULT_PIXELS_PER_BEAT)).toBe(100);
    expect(zoomPercent(48, DEFAULT_PIXELS_PER_BEAT)).toBe(200);
    expect(zoomPercent(56, DEFAULT_TRACK_ROW_HEIGHT)).toBe(100);
  });
});

describe("stepZoom", () => {
  it("steps within bounds", () => {
    expect(stepZoom(24, "in", MIN_PIXELS_PER_BEAT, MAX_PIXELS_PER_BEAT)).toBeGreaterThan(24);
    expect(stepZoom(8, "out", MIN_PIXELS_PER_BEAT, MAX_PIXELS_PER_BEAT)).toBe(8);
    expect(stepZoom(64, "in", MIN_PIXELS_PER_BEAT, MAX_PIXELS_PER_BEAT)).toBe(64);
  });
});

describe("computeHorizontalZoomScroll", () => {
  it("anchors zoom near the cursor", () => {
    const scrollLeft = computeHorizontalZoomScroll(120, 80, 24, 48);
    expect(scrollLeft).toBe(320);
  });

  it("never returns negative scroll", () => {
    expect(computeHorizontalZoomScroll(0, 10, 48, 24)).toBe(0);
  });
});

describe("computeVerticalZoomScroll", () => {
  it("anchors zoom near the cursor", () => {
    const scrollTop = computeVerticalZoomScroll(112, 28, 56, 84);
    expect(scrollTop).toBe(182);
  });

  it("never returns negative scroll", () => {
    expect(computeVerticalZoomScroll(0, 10, 84, 56)).toBe(0);
  });
});

describe("clampBeat", () => {
  it("clamps to the project beat range", () => {
    expect(clampBeat(-4, 128)).toBe(0);
    expect(clampBeat(64, 128)).toBe(64);
    expect(clampBeat(200, 128)).toBe(128);
    expect(clampBeat(10, 0)).toBe(0);
  });
});

describe("pointerToSeekBeat", () => {
  it("maps pointer position to beats with clamping", () => {
    expect(pointerToSeekBeat(200, -280, 24, 128)).toBe(20);
    expect(pointerToSeekBeat(50, 100, 24, 128)).toBe(0);
    expect(pointerToSeekBeat(5000, 0, 24, 128)).toBe(128);
  });
});

describe("stepSeekBeat", () => {
  it("steps by beat or bar within bounds", () => {
    expect(stepSeekBeat(8, 1, 4, 32, "beat")).toBe(9);
    expect(stepSeekBeat(8, -1, 4, 32, "bar")).toBe(4);
    expect(stepSeekBeat(30, 1, 4, 32, "bar")).toBe(32);
    expect(stepSeekBeat(1, -1, 4, 32, "beat")).toBe(0);
  });
});

describe("formatSeekAriaValue", () => {
  it("formats bar and beat for assistive text", () => {
    expect(formatSeekAriaValue(0, 4)).toBe("Bar 1, beat 1");
    expect(formatSeekAriaValue(9, 4)).toBe("Bar 3, beat 2");
  });
});

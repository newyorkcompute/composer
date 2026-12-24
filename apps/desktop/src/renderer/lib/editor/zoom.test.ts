import { describe, expect, it, vi } from "vitest";
import {
  applyShiftWheelHorizontalScroll,
  barGridBackground,
  beatGridBackground,
  barToPx,
  beatToPx,
  clampBeat,
  clampPixelsPerBeat,
  clampScrollOffset,
  clampTrackRowHeight,
  computeHorizontalZoomScroll,
  computeVerticalZoomScroll,
  DEFAULT_PIXELS_PER_BEAT,
  DEFAULT_TRACK_ROW_HEIGHT,
  formatSeekAriaValue,
  HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR,
  isTimeZoomWheelEvent,
  MAX_PIXELS_PER_BEAT,
  MAX_TRACK_ROW_HEIGHT,
  MIN_PIXELS_PER_BEAT,
  MIN_TRACK_ROW_HEIGHT,
  pointerToSeekBeat,
  pointerXToContentPx,
  previewScaledCssPx,
  pxToBeat,
  rulerBarLines,
  rulerLabelStep,
  stepSeekBeat,
  stepZoom,
  wheelZoomFactor,
  zoomPercent,
} from "./zoom";

const FOUR_FOUR = { beatsPerBar: 4, beatUnit: 4 };
const SIX_EIGHT = { beatsPerBar: 6, beatUnit: 8 };

describe("clampPixelsPerBeat", () => {
  it("clamps to the usable horizontal range", () => {
    expect(clampPixelsPerBeat(0.5)).toBe(MIN_PIXELS_PER_BEAT);
    expect(clampPixelsPerBeat(4)).toBe(4);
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

describe("previewScaledCssPx", () => {
  it("scales committed layout px by the inherited preview factor", () => {
    expect(previewScaledCssPx(96)).toBe(
      `calc(96px * var(${HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR}, 1))`,
    );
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

describe("beatGridBackground", () => {
  it("draws one vertical line per beat", () => {
    const background = beatGridBackground(24, 1);
    expect(background).toContain("calc(24px");
    expect(background).toContain("var(--border-subtle)");
    expect(background).toContain("repeating-linear-gradient");
  });
});

describe("beatGridBackground with a snap grid", () => {
  it("adds lines for steps finer than a beat when they have room", () => {
    const lineCount = (snap: number, pixelsPerBeat = 48) =>
      beatGridBackground(pixelsPerBeat, 1, snap).match(/repeating-linear-gradient/g)?.length;
    expect(lineCount(1 / 3)).toBe(2);
    expect(beatGridBackground(48, 1, 1 / 3)).toContain("16px");
    expect(lineCount(1)).toBe(1);
    expect(lineCount(1 / 8, 24)).toBe(1);
  });
});

describe("barGridBackground", () => {
  it("draws bar, beat, and sixteenth-note layers at normal zoom", () => {
    const background = barGridBackground(FOUR_FOUR, 24);

    expect(background).toContain("96px");
    expect(background).toContain("24px");
    expect(background).toContain("6px");
    expect(background).toContain(`var(${HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR}, 1)`);
    expect(background.match(/repeating-linear-gradient/g)).toHaveLength(3);
  });

  it("draws 6/8 bars three quarter notes apart, with a line for each eighth", () => {
    const background = barGridBackground(SIX_EIGHT, 24);
    expect(background).toContain("72px");
    expect(background).toContain("12px");
  });

  it("starts each line where the ruler's line for that bar starts", () => {
    const stops = (background: string) =>
      background.replaceAll(/color-mix\([^)]*\)[^)]*\)/g, "COLOR").split("), repeating")[0];
    const grid = barGridBackground(FOUR_FOUR, 8);
    expect(stops(grid)).toContain("90deg, COLOR 0, COLOR 1px, transparent 1px");
    expect(stops(rulerBarLines(32))).toBe(stops(grid));
  });

  it("removes fine grid layers while zooming out", () => {
    const mediumZoom = barGridBackground(FOUR_FOUR, 16);
    const farZoom = barGridBackground(FOUR_FOUR, 8);
    const overviewZoom = barGridBackground(FOUR_FOUR, 1);

    expect(mediumZoom.match(/repeating-linear-gradient/g)).toHaveLength(2);
    expect(farZoom.match(/repeating-linear-gradient/g)).toHaveLength(1);
    expect(overviewZoom.match(/repeating-linear-gradient/g)).toHaveLength(1);
  });
});

describe("zoomPercent", () => {
  it("returns percentage relative to baseline", () => {
    expect(zoomPercent(24, DEFAULT_PIXELS_PER_BEAT)).toBe(100);
    expect(zoomPercent(48, DEFAULT_PIXELS_PER_BEAT)).toBe(200);
    expect(zoomPercent(60, DEFAULT_TRACK_ROW_HEIGHT)).toBe(100);
  });
});

describe("rulerLabelStep", () => {
  it("uses powers-of-two bar intervals as labels get dense", () => {
    expect(rulerLabelStep(96)).toBe(1);
    expect(rulerLabelStep(16)).toBe(8);
    expect(rulerLabelStep(4)).toBe(32);
  });
});

describe("stepZoom", () => {
  it("steps within bounds", () => {
    expect(stepZoom(24, "in", MIN_PIXELS_PER_BEAT, MAX_PIXELS_PER_BEAT)).toBeGreaterThan(24);
    expect(stepZoom(1, "out", MIN_PIXELS_PER_BEAT, MAX_PIXELS_PER_BEAT)).toBe(1);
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

describe("clampScrollOffset", () => {
  it("clamps scroll offsets to content bounds", () => {
    expect(clampScrollOffset(50, 200, 100)).toBe(50);
    expect(clampScrollOffset(150, 200, 100)).toBe(100);
    expect(clampScrollOffset(-10, 200, 100)).toBe(0);
    expect(clampScrollOffset(20, 80, 100)).toBe(0);
  });
});

describe("isTimeZoomWheelEvent", () => {
  it("treats ctrl or meta wheel as time zoom, including trackpad pinch", () => {
    expect(isTimeZoomWheelEvent({ ctrlKey: true, metaKey: false })).toBe(true);
    expect(isTimeZoomWheelEvent({ ctrlKey: false, metaKey: true })).toBe(true);
    expect(isTimeZoomWheelEvent({ ctrlKey: false, metaKey: false })).toBe(false);
  });
});

describe("wheelZoomFactor", () => {
  it("is neutral at zero", () => {
    expect(wheelZoomFactor(0)).toBe(1);
  });

  it("scales zoom roughly 1% per delta unit", () => {
    expect(wheelZoomFactor(1)).toBeCloseTo(0.99, 2);
    expect(wheelZoomFactor(-1)).toBeCloseTo(1.01, 2);
    expect(wheelZoomFactor(3)).toBeCloseTo(Math.exp(-0.03), 4);
  });

  it("is symmetric and reciprocal for opposite deltas", () => {
    for (const delta of [0.5, 1, 4, 12]) {
      expect(wheelZoomFactor(delta) * wheelZoomFactor(-delta)).toBeCloseTo(1, 10);
    }
  });

  it("caps extreme single-event deltas around 25%", () => {
    const zoomIn = wheelZoomFactor(-100);
    const zoomOut = wheelZoomFactor(100);
    expect(zoomIn).toBeLessThanOrEqual(1.25);
    expect(zoomOut).toBeGreaterThanOrEqual(0.8);
    expect(zoomIn).toBeCloseTo(Math.exp(0.22), 3);
    expect(zoomOut).toBeCloseTo(Math.exp(-0.22), 3);
  });
});

describe("applyShiftWheelHorizontalScroll", () => {
  it("scrolls horizontally for shift+vertical wheel", () => {
    const element = { scrollLeft: 10 } as HTMLElement;
    const preventDefault = vi.fn();
    const handled = applyShiftWheelHorizontalScroll(element, {
      shiftKey: true,
      deltaX: 0,
      deltaY: 24,
      preventDefault,
    });
    expect(handled).toBe(true);
    expect(element.scrollLeft).toBe(34);
    expect(preventDefault).toHaveBeenCalledOnce();
  });

  it("ignores non-shift wheel events", () => {
    const element = { scrollLeft: 10 } as HTMLElement;
    const preventDefault = vi.fn();
    const handled = applyShiftWheelHorizontalScroll(element, {
      shiftKey: false,
      deltaX: 0,
      deltaY: 24,
      preventDefault,
    });
    expect(handled).toBe(false);
    expect(element.scrollLeft).toBe(10);
    expect(preventDefault).not.toHaveBeenCalled();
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
    expect(stepSeekBeat(8, 1, FOUR_FOUR, 32, "beat")).toBe(9);
    expect(stepSeekBeat(8, -1, FOUR_FOUR, 32, "bar")).toBe(4);
    expect(stepSeekBeat(30, 1, FOUR_FOUR, 32, "bar")).toBe(32);
    expect(stepSeekBeat(1, -1, FOUR_FOUR, 32, "beat")).toBe(0);
    expect(stepSeekBeat(3, 1, SIX_EIGHT, 32, "beat")).toBe(3.5);
    expect(stepSeekBeat(3, 1, SIX_EIGHT, 32, "bar")).toBe(6);
  });
});

describe("formatSeekAriaValue", () => {
  it("formats bar and beat for assistive text", () => {
    expect(formatSeekAriaValue(0, FOUR_FOUR)).toBe("Bar 1, beat 1");
    expect(formatSeekAriaValue(9, FOUR_FOUR)).toBe("Bar 3, beat 2");
    expect(formatSeekAriaValue(5.5, SIX_EIGHT)).toBe("Bar 2, beat 6");
  });
});

import { describe, expect, it } from "vitest";
import {
  MAX_CANVAS_DIMENSION,
  MAX_TIMELINE_WAVEFORM_DPR,
  computeCanvasLayout,
  intersectWithViewport,
  mapVisibleRegionToSource,
} from "./waveform-viewport";

describe("intersectWithViewport", () => {
  it("returns the full container when fully inside the viewport", () => {
    const result = intersectWithViewport(
      { left: 100, top: 50, width: 200, height: 40 },
      { left: 0, top: 0, width: 1280, height: 800 },
    );

    expect(result).toEqual({
      visibleLeft: 0,
      visibleWidth: 200,
      visibleHeight: 40,
      isIntersecting: true,
    });
  });

  it("slices a partially off-screen container", () => {
    const result = intersectWithViewport(
      { left: -50, top: 0, width: 300, height: 40 },
      { left: 0, top: 0, width: 200, height: 800 },
    );

    expect(result.visibleLeft).toBe(50);
    expect(result.visibleWidth).toBe(200);
    expect(result.isIntersecting).toBe(true);
  });

  it("reports non-intersecting when fully outside the viewport", () => {
    const result = intersectWithViewport(
      { left: 500, top: 0, width: 100, height: 40 },
      { left: 0, top: 0, width: 200, height: 800 },
    );

    expect(result.isIntersecting).toBe(false);
    expect(result.visibleWidth).toBe(0);
  });
});

describe("mapVisibleRegionToSource", () => {
  it("maps a centered viewport slice to the matching source subsection", () => {
    const mapped = mapVisibleRegionToSource(100, 200, 1000, 0, 10);

    expect(mapped.sourceStartSeconds).toBeCloseTo(1);
    expect(mapped.sourceEndSeconds).toBeCloseTo(3);
    expect(mapped.pixelsWide).toBe(200);
  });

  it("clamps when the visible slice exceeds drawable width", () => {
    const mapped = mapVisibleRegionToSource(900, 200, 1000, 2, 8);

    expect(mapped.sourceStartSeconds).toBeCloseTo(7.4);
    expect(mapped.sourceEndSeconds).toBeCloseTo(8);
    expect(mapped.pixelsWide).toBe(100);
    expect(mapped.audibleLeft).toBe(0);
    expect(mapped.audibleWidth).toBe(100);
  });

  it("positions a left-side partial audible intersection within the tile", () => {
    const mapped = mapVisibleRegionToSource(-50, 100, 100, 0, 10);

    expect(mapped.sourceStartSeconds).toBeCloseTo(0);
    expect(mapped.sourceEndSeconds).toBeCloseTo(5);
    expect(mapped.pixelsWide).toBe(50);
    expect(mapped.audibleLeft).toBe(50);
    expect(mapped.audibleWidth).toBe(50);
  });

  it("limits a right-side partial audible intersection before the silent tail", () => {
    const mapped = mapVisibleRegionToSource(75, 50, 100, 0, 10);

    expect(mapped.sourceStartSeconds).toBeCloseTo(7.5);
    expect(mapped.sourceEndSeconds).toBeCloseTo(10);
    expect(mapped.pixelsWide).toBe(25);
    expect(mapped.audibleLeft).toBe(0);
    expect(mapped.audibleWidth).toBe(25);
  });

  it("returns an empty drawable range for a fully silent tail", () => {
    const mapped = mapVisibleRegionToSource(125, 50, 100, 0, 10);

    expect(mapped.sourceStartSeconds).toBe(10);
    expect(mapped.sourceEndSeconds).toBe(10);
    expect(mapped.pixelsWide).toBe(0);
    expect(mapped.audibleLeft).toBe(0);
    expect(mapped.audibleWidth).toBe(0);
  });

  it("returns zero pixels for empty visible width", () => {
    const mapped = mapVisibleRegionToSource(0, 0, 500, 1, 5);
    expect(mapped.pixelsWide).toBe(0);
    expect(mapped.sourceStartSeconds).toBe(1);
    expect(mapped.sourceEndSeconds).toBe(1);
    expect(mapped.audibleWidth).toBe(0);
  });
});

describe("computeCanvasLayout", () => {
  it("sizes backing store by DPR for the visible slice only", () => {
    const layout = computeCanvasLayout(120, 240, 32, 2);

    expect(layout.cssLeft).toBe(120);
    expect(layout.cssWidth).toBe(240);
    expect(layout.canvasWidth).toBe(480);
    expect(layout.canvasHeight).toBe(64);
  });

  it("caps backing-store dimensions to the browser limit", () => {
    const layout = computeCanvasLayout(0, 20_000, 20_000, 2, 4096);

    expect(layout.canvasWidth).toBeLessThanOrEqual(4096);
    expect(layout.canvasHeight).toBeLessThanOrEqual(4096);
  });

  it("returns zero canvas dimensions for empty visible regions", () => {
    const layout = computeCanvasLayout(0, 0, 40, 2);
    expect(layout.canvasWidth).toBe(0);
    expect(layout.canvasHeight).toBe(0);
  });

  it("exports a conservative default max dimension", () => {
    expect(MAX_CANVAS_DIMENSION).toBeGreaterThan(0);
  });

  it("caps effective DPR for timeline waveforms", () => {
    const layout = computeCanvasLayout(0, 200, 40, 3);

    expect(layout.dpr).toBe(MAX_TIMELINE_WAVEFORM_DPR);
    expect(layout.canvasWidth).toBe(400);
    expect(layout.canvasHeight).toBe(80);
  });

  it("uses at least 1x DPR when device ratio is below 1", () => {
    const layout = computeCanvasLayout(0, 100, 20, 0.5);

    expect(layout.dpr).toBe(1);
    expect(layout.canvasWidth).toBe(100);
    expect(layout.canvasHeight).toBe(20);
  });
});

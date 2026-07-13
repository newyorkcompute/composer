import { describe, expect, it } from "vitest";
import {
  beatFromClipScrollDrop,
  resolveDropImportPlacement,
  trackIndexFromScrollDrop,
} from "./drop-import-position";

function fakeScroll(opts: {
  left: number;
  top: number;
  width: number;
  height: number;
  scrollLeft?: number;
  scrollTop?: number;
}) {
  return {
    scrollLeft: opts.scrollLeft ?? 0,
    scrollTop: opts.scrollTop ?? 0,
    getBoundingClientRect: () =>
      ({
        left: opts.left,
        top: opts.top,
        right: opts.left + opts.width,
        bottom: opts.top + opts.height,
        width: opts.width,
        height: opts.height,
      }) as DOMRect,
  };
}

describe("beatFromClipScrollDrop", () => {
  it("returns null when the pointer is outside the clip scroll viewport", () => {
    const scroll = fakeScroll({
      left: 200,
      top: 100,
      width: 800,
      height: 400,
      scrollLeft: 0,
    });

    expect(beatFromClipScrollDrop(100, 200, scroll, 24, 64)).toBeNull();
    expect(beatFromClipScrollDrop(250, 50, scroll, 24, 64)).toBeNull();
  });

  it("maps viewport X plus scrollLeft into a clamped beat", () => {
    const scroll = fakeScroll({
      left: 200,
      top: 100,
      width: 800,
      height: 400,
      scrollLeft: 240,
    });

    // contentPx = (440 - 200) + 240 = 480 → 480/24 = 20
    expect(beatFromClipScrollDrop(440, 200, scroll, 24, 64)).toBe(20);
  });

  it("clamps to the project end", () => {
    const scroll = fakeScroll({
      left: 0,
      top: 0,
      width: 1000,
      height: 400,
      scrollLeft: 480,
    });

    // contentPx = (200 - 0) + 480 = 680 → 680/24 ≈ 28.33, clamped to 16
    expect(beatFromClipScrollDrop(200, 100, scroll, 24, 16)).toBe(16);
  });
});

describe("trackIndexFromScrollDrop", () => {
  it("returns the track row under the pointer", () => {
    const scroll = fakeScroll({
      left: 0,
      top: 100,
      width: 200,
      height: 200,
      scrollTop: 0,
    });

    expect(trackIndexFromScrollDrop(130, scroll, 56, 3)).toBe(0);
    expect(trackIndexFromScrollDrop(170, scroll, 56, 3)).toBe(1);
  });

  it("returns null below existing tracks so callers can create a new track", () => {
    const scroll = fakeScroll({
      left: 0,
      top: 100,
      width: 200,
      height: 400,
      scrollTop: 0,
    });

    // 3 tracks × 56 = 168px of rows; y=100+200 = contentPy 200 → index 3
    expect(trackIndexFromScrollDrop(300, scroll, 56, 3)).toBeNull();
  });

  it("accounts for vertical scroll", () => {
    const scroll = fakeScroll({
      left: 0,
      top: 100,
      width: 200,
      height: 200,
      scrollTop: 56,
    });

    // contentPy = (130 - 100) + 56 = 86 → index 1
    expect(trackIndexFromScrollDrop(130, scroll, 56, 4)).toBe(1);
  });
});

describe("resolveDropImportPlacement", () => {
  it("marks drops below tracks as outside existing tracks", () => {
    const clipScroll = fakeScroll({
      left: 200,
      top: 100,
      width: 800,
      height: 400,
    });

    const placement = resolveDropImportPlacement(400, 320, {
      clipScroll,
      trackScroll: null,
      pixelsPerBeat: 24,
      trackRowHeight: 56,
      maxBeat: 64,
      trackCount: 2,
    });

    expect(placement.overArrangement).toBe(true);
    expect(placement.trackIndex).toBeNull();
    expect(placement.startBeat).toBeCloseTo((400 - 200) / 24);
  });
});

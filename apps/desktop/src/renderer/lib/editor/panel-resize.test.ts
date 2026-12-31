import { describe, expect, it } from "vitest";
import {
  COMPOSER_PANEL_DEFAULT_WIDTH,
  COMPOSER_PANEL_MIN_WIDTH,
  BROWSER_PANEL_DEFAULT_WIDTH,
  BROWSER_PANEL_MIN_WIDTH,
  TRACK_HEADER_CLIP_MIN_WIDTH,
  TRACK_HEADER_DEFAULT_WIDTH,
  TRACK_HEADER_MAX_WIDTH_CAP,
  TRACK_HEADER_MIN_WIDTH,
  applySeparatorDrag,
  applySeparatorKeyboardResize,
  composerPanelDesktopBounds,
  composerPanelMobileBounds,
  browserPanelBounds,
  mixerBounds,
  pianoRollBounds,
  trackHeaderBounds,
} from "./panel-resize";

describe("applySeparatorDrag on a top edge", () => {
  it("increases size when dragging upward", () => {
    expect(applySeparatorDrag(200, -20, "horizontal", 140, 520)).toBe(220);
  });

  it("decreases size when dragging downward", () => {
    expect(applySeparatorDrag(200, 30, "horizontal", 140, 520)).toBe(170);
  });

  it("clamps to min and max", () => {
    expect(applySeparatorDrag(150, 20, "horizontal", 140, 520)).toBe(140);
    expect(applySeparatorDrag(510, -30, "horizontal", 140, 520)).toBe(520);
  });
});

describe("mixerBounds", () => {
  it("leaves the arrangement at least 40% of the window", () => {
    expect(mixerBounds(600)).toEqual({ min: 240, max: 360, default: 360 });
    expect(mixerBounds(2000)).toEqual({ min: 240, max: 640, default: 520 });
  });
});

describe("applySeparatorDrag on a left edge", () => {
  it("widens when dragging left", () => {
    expect(applySeparatorDrag(360, -40, "vertical", 320, 640)).toBe(400);
  });

  it("narrows when dragging right", () => {
    expect(applySeparatorDrag(360, 25, "vertical", 320, 640)).toBe(335);
  });

  it("clamps to min and max", () => {
    expect(applySeparatorDrag(330, 20, "vertical", 320, 640)).toBe(320);
    expect(applySeparatorDrag(630, -20, "vertical", 320, 640)).toBe(640);
  });
});

describe("applySeparatorDrag on a right edge", () => {
  it("widens when dragging right", () => {
    expect(applySeparatorDrag(200, 40, "vertical", 160, 480, "end")).toBe(240);
  });

  it("narrows when dragging left", () => {
    expect(applySeparatorDrag(200, -25, "vertical", 160, 480, "end")).toBe(175);
  });

  it("clamps to min and max", () => {
    expect(applySeparatorDrag(165, -20, "vertical", 160, 480, "end")).toBe(160);
    expect(applySeparatorDrag(470, 20, "vertical", 160, 480, "end")).toBe(480);
  });
});

describe("applySeparatorKeyboardResize", () => {
  it("resizes horizontal separators with arrow keys", () => {
    expect(
      applySeparatorKeyboardResize(200, "ArrowUp", false, "horizontal", 140, 520),
    ).toBe(208);
    expect(
      applySeparatorKeyboardResize(200, "ArrowDown", false, "horizontal", 140, 520),
    ).toBe(192);
    expect(
      applySeparatorKeyboardResize(200, "ArrowUp", true, "horizontal", 140, 520),
    ).toBe(224);
  });

  it("resizes vertical separators with arrow keys", () => {
    expect(
      applySeparatorKeyboardResize(360, "ArrowLeft", false, "vertical", 320, 640),
    ).toBe(368);
    expect(
      applySeparatorKeyboardResize(360, "ArrowRight", false, "vertical", 320, 640),
    ).toBe(352);
  });

  it("resizes right-edge vertical separators with inverted arrow keys", () => {
    expect(
      applySeparatorKeyboardResize(
        200,
        "ArrowRight",
        false,
        "vertical",
        160,
        480,
        "end",
      ),
    ).toBe(208);
    expect(
      applySeparatorKeyboardResize(
        200,
        "ArrowLeft",
        false,
        "vertical",
        160,
        480,
        "end",
      ),
    ).toBe(192);
    expect(
      applySeparatorKeyboardResize(
        200,
        "ArrowRight",
        true,
        "vertical",
        160,
        480,
        "end",
      ),
    ).toBe(224);
  });

  it("jumps to min and max with Home and End", () => {
    expect(
      applySeparatorKeyboardResize(200, "Home", false, "horizontal", 140, 520),
    ).toBe(140);
    expect(
      applySeparatorKeyboardResize(200, "End", false, "horizontal", 140, 520),
    ).toBe(520);
  });

  it("ignores unrelated keys", () => {
    expect(
      applySeparatorKeyboardResize(200, "Enter", false, "horizontal", 140, 520),
    ).toBeNull();
  });
});

describe("pianoRollBounds", () => {
  it("limits max height to 60% of the viewport", () => {
    const bounds = pianoRollBounds(1000);
    expect(bounds.max).toBe(520);
    expect(bounds.max).toBeLessThanOrEqual(1000 * 0.6);
  });
});

describe("composerPanelDesktopBounds", () => {
  it("keeps the default width at 360px on wide viewports", () => {
    const bounds = composerPanelDesktopBounds(1400);
    expect(bounds.default).toBe(COMPOSER_PANEL_DEFAULT_WIDTH);
    expect(bounds.min).toBe(COMPOSER_PANEL_MIN_WIDTH);
  });

  it("caps width when the viewport is narrow", () => {
    const bounds = composerPanelDesktopBounds(900);
    expect(bounds.max).toBeLessThanOrEqual(640);
    expect(bounds.max).toBeLessThanOrEqual(900 - 480);
  });
});

describe("browserPanelBounds", () => {
  it("keeps the default width on a wide arrangement", () => {
    const bounds = browserPanelBounds(1400);
    expect(bounds.default).toBe(BROWSER_PANEL_DEFAULT_WIDTH);
    expect(bounds.min).toBe(BROWSER_PANEL_MIN_WIDTH);
  });

  it("shrinks when the arrangement is narrow", () => {
    const bounds = browserPanelBounds(730);
    expect(bounds.max).toBeLessThanOrEqual(BROWSER_PANEL_DEFAULT_WIDTH);
    expect(bounds.default).toBeLessThanOrEqual(bounds.max);
  });
});

describe("composerPanelMobileBounds", () => {
  it("defaults to about 40vh", () => {
    const bounds = composerPanelMobileBounds(700);
    expect(bounds.default).toBe(280);
  });

  it("enforces mobile min and max heights", () => {
    const bounds = composerPanelMobileBounds(700);
    expect(bounds.min).toBe(180);
    expect(bounds.max).toBe(455);
  });
});

describe("trackHeaderBounds", () => {
  it("uses the default width on wide editor areas", () => {
    const bounds = trackHeaderBounds(1200);
    expect(bounds.default).toBe(TRACK_HEADER_DEFAULT_WIDTH);
    expect(bounds.min).toBe(TRACK_HEADER_MIN_WIDTH);
  });

  it("caps width to leave room for the clip timeline", () => {
    const bounds = trackHeaderBounds(540);
    expect(bounds.max).toBeLessThanOrEqual(TRACK_HEADER_MAX_WIDTH_CAP);
    expect(bounds.max).toBeLessThanOrEqual(540 - TRACK_HEADER_CLIP_MIN_WIDTH);
  });

  it("uses the minimum width when the editor area is very narrow", () => {
    const bounds = trackHeaderBounds(420);
    expect(bounds.max).toBe(TRACK_HEADER_MIN_WIDTH);
    expect(bounds.default).toBe(TRACK_HEADER_MIN_WIDTH);
  });
});

import { describe, expect, it } from "vitest";
import {
  PIANO_ROLL_COLLAPSED_HEIGHT,
  PIANO_ROLL_DEFAULT_HEIGHT,
  PIANO_ROLL_MIN_HEIGHT,
  COMPOSER_PANEL_DEFAULT_OPEN,
  COMPOSER_PANEL_DEFAULT_WIDTH,
  COMPOSER_PANEL_MIN_WIDTH,
  BROWSER_PANEL_DEFAULT_OPEN,
  BROWSER_PANEL_DEFAULT_WIDTH,
  BROWSER_PANEL_MIN_WIDTH,
  TRACK_HEADER_CLIP_MIN_WIDTH,
  TRACK_HEADER_DEFAULT_WIDTH,
  TRACK_HEADER_MAX_WIDTH_CAP,
  TRACK_HEADER_MIN_WIDTH,
  applyHorizontalLeftEdgeDrag,
  applyHorizontalRightEdgeDrag,
  applySeparatorKeyboardResize,
  applyVerticalTopEdgeDrag,
  clampDimension,
  composerPanelDesktopBounds,
  composerPanelMobileBounds,
  browserPanelBounds,
  effectivePianoRollHeight,
  formatPanelCssVarValue,
  pianoRollBounds,
  trackHeaderBounds,
} from "./panel-resize";

describe("clampDimension", () => {
  it("clamps values to the provided range", () => {
    expect(clampDimension(50, 100, 200)).toBe(100);
    expect(clampDimension(250, 100, 200)).toBe(200);
    expect(clampDimension(150, 100, 200)).toBe(150);
  });
});

describe("applyVerticalTopEdgeDrag", () => {
  it("increases size when dragging upward", () => {
    expect(applyVerticalTopEdgeDrag(200, -20, 140, 520)).toBe(220);
  });

  it("decreases size when dragging downward", () => {
    expect(applyVerticalTopEdgeDrag(200, 30, 140, 520)).toBe(170);
  });

  it("clamps to min and max", () => {
    expect(applyVerticalTopEdgeDrag(150, 20, 140, 520)).toBe(140);
    expect(applyVerticalTopEdgeDrag(510, -30, 140, 520)).toBe(520);
  });
});

describe("applyHorizontalLeftEdgeDrag", () => {
  it("widens when dragging left", () => {
    expect(applyHorizontalLeftEdgeDrag(360, -40, 320, 640)).toBe(400);
  });

  it("narrows when dragging right", () => {
    expect(applyHorizontalLeftEdgeDrag(360, 25, 320, 640)).toBe(335);
  });

  it("clamps to min and max", () => {
    expect(applyHorizontalLeftEdgeDrag(330, 20, 320, 640)).toBe(320);
    expect(applyHorizontalLeftEdgeDrag(630, -20, 320, 640)).toBe(640);
  });
});

describe("applyHorizontalRightEdgeDrag", () => {
  it("widens when dragging right", () => {
    expect(applyHorizontalRightEdgeDrag(200, 40, 160, 480)).toBe(240);
  });

  it("narrows when dragging left", () => {
    expect(applyHorizontalRightEdgeDrag(200, -25, 160, 480)).toBe(175);
  });

  it("clamps to min and max", () => {
    expect(applyHorizontalRightEdgeDrag(165, -20, 160, 480)).toBe(160);
    expect(applyHorizontalRightEdgeDrag(470, 20, 160, 480)).toBe(480);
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

describe("effectivePianoRollHeight", () => {
  const bounds = { min: PIANO_ROLL_MIN_HEIGHT, max: 520 };

  it("returns the collapsed header height when collapsed", () => {
    expect(effectivePianoRollHeight(280, true, bounds)).toBe(
      PIANO_ROLL_COLLAPSED_HEIGHT,
    );
  });

  it("clamps the stored expanded height when expanded", () => {
    expect(effectivePianoRollHeight(280, false, bounds)).toBe(280);
    expect(effectivePianoRollHeight(80, false, bounds)).toBe(
      PIANO_ROLL_MIN_HEIGHT,
    );
    expect(effectivePianoRollHeight(600, false, bounds)).toBe(520);
  });
});

describe("pianoRollBounds", () => {
  it("uses the default height near 200px", () => {
    const bounds = pianoRollBounds(900);
    expect(bounds.default).toBe(PIANO_ROLL_DEFAULT_HEIGHT);
    expect(bounds.min).toBe(PIANO_ROLL_MIN_HEIGHT);
  });

  it("limits max height to 60% of the viewport", () => {
    const bounds = pianoRollBounds(1000);
    expect(bounds.max).toBe(520);
    expect(bounds.max).toBeLessThanOrEqual(1000 * 0.6);
  });
});

describe("composerPanelDesktopBounds", () => {
  it("starts with the composer panel closed on fresh launch", () => {
    expect(COMPOSER_PANEL_DEFAULT_OPEN).toBe(false);
  });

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
  it("opens the sample browser by default", () => {
    expect(BROWSER_PANEL_DEFAULT_OPEN).toBe(true);
  });

  it("keeps the default width on a wide arrangement", () => {
    const bounds = browserPanelBounds(1400);
    expect(bounds.default).toBe(BROWSER_PANEL_DEFAULT_WIDTH);
    expect(bounds.min).toBe(BROWSER_PANEL_MIN_WIDTH);
  });

  it("shrinks when the arrangement is narrow", () => {
    const bounds = browserPanelBounds(900);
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
  it("keeps the default width at 200px on wide editor areas", () => {
    const bounds = trackHeaderBounds(1200);
    expect(bounds.default).toBe(TRACK_HEADER_DEFAULT_WIDTH);
    expect(bounds.min).toBe(TRACK_HEADER_MIN_WIDTH);
  });

  it("caps width to leave room for the clip timeline", () => {
    const bounds = trackHeaderBounds(500);
    expect(bounds.max).toBeLessThanOrEqual(TRACK_HEADER_MAX_WIDTH_CAP);
    expect(bounds.max).toBeLessThanOrEqual(500 - TRACK_HEADER_CLIP_MIN_WIDTH);
  });

  it("uses the minimum width when the editor area is very narrow", () => {
    const bounds = trackHeaderBounds(420);
    expect(bounds.max).toBe(TRACK_HEADER_MIN_WIDTH);
    expect(bounds.default).toBe(TRACK_HEADER_MIN_WIDTH);
  });
});

describe("formatPanelCssVarValue", () => {
  it("formats pixel values for CSS custom properties", () => {
    expect(formatPanelCssVarValue(360)).toBe("360px");
  });
});

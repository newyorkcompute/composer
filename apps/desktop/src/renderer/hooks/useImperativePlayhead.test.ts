import { describe, expect, it } from "vitest";
import { HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR } from "@/lib/editor/zoom";
import { playheadTransform, playheadTranslateX } from "./useImperativePlayhead";

describe("playheadTranslateX", () => {
  it("defaults preview scale to 1 when the CSS variable is unset", () => {
    expect(playheadTranslateX(96)).toBe(
      `calc(96px * var(${HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR}, 1))`,
    );
  });
});

describe("playheadTransform", () => {
  it("wraps the preview-aware X translation in translate3d", () => {
    expect(playheadTransform(96)).toBe(
      `translate3d(calc(96px * var(${HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR}, 1)), 0, 0)`,
    );
  });
});

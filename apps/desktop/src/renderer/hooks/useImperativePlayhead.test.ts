import { describe, expect, it } from "vitest";
import { HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR } from "@/lib/editor/zoom";
import { playheadTransform } from "./useImperativePlayhead";

describe("playheadTransform", () => {
  it("wraps the preview-aware X translation in translate3d", () => {
    expect(playheadTransform(96)).toBe(
      `translate3d(calc(96px * var(${HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR}, 1)), 0, 0)`,
    );
  });
});

import { describe, expect, it, vi } from "vitest";

import {
  beginArrangementPointerDrag,
  endArrangementPointerDrag,
  isArrangementPointerDragActive,
  registerArrangementHorizontalZoomSink,
} from "./arrangement-pointer-drag-guard";

describe("arrangement-pointer-drag-guard", () => {
  it("finalizes horizontal zoom preview when a reposition drag begins", () => {
    const finalizePreview = vi.fn();
    registerArrangementHorizontalZoomSink({ finalizePreview });

    beginArrangementPointerDrag();
    expect(finalizePreview).toHaveBeenCalledOnce();
    expect(isArrangementPointerDragActive()).toBe(true);

    endArrangementPointerDrag();
    expect(isArrangementPointerDragActive()).toBe(false);
    registerArrangementHorizontalZoomSink(null);
  });

  it("keeps drag depth balanced across nested sessions", () => {
    registerArrangementHorizontalZoomSink({ finalizePreview: vi.fn() });

    beginArrangementPointerDrag();
    beginArrangementPointerDrag();
    expect(isArrangementPointerDragActive()).toBe(true);

    endArrangementPointerDrag();
    expect(isArrangementPointerDragActive()).toBe(true);

    endArrangementPointerDrag();
    expect(isArrangementPointerDragActive()).toBe(false);
    registerArrangementHorizontalZoomSink(null);
  });
});
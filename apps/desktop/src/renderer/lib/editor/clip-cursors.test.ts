// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  applyActiveClipDragCursor,
  clearActiveClipDragCursor,
  CLIP_DRAG_CURSOR_ATTR,
} from "./clip-cursors";

describe("clip-cursors", () => {
  it("has a cursor in globals.css for each kind", () => {
    const css = readFileSync(
      resolve(__dirname, "../../globals.css"),
      "utf8",
    );
    for (const kind of ["loop", "trim", "move", "copy"]) {
      expect(css).toContain(`[${CLIP_DRAG_CURSOR_ATTR}="${kind}"] {`);
    }
  });

  it("sets and clears the cursor of the element that holds the pointer", () => {
    const element = document.createElement("div");

    applyActiveClipDragCursor("loop-end", element);
    expect(element.getAttribute(CLIP_DRAG_CURSOR_ATTR)).toBe("loop");

    applyActiveClipDragCursor("trim-end", element);
    expect(element.getAttribute(CLIP_DRAG_CURSOR_ATTR)).toBe("trim");

    applyActiveClipDragCursor("move", element);
    expect(element.getAttribute(CLIP_DRAG_CURSOR_ATTR)).toBe("move");

    clearActiveClipDragCursor();
    expect(element.hasAttribute(CLIP_DRAG_CURSOR_ATTR)).toBe(false);
  });

  it("leaves no cursor behind when another element takes over", () => {
    const first = document.createElement("div");
    const second = document.createElement("div");

    applyActiveClipDragCursor("move", first);
    applyActiveClipDragCursor("copy", second);

    expect(first.hasAttribute(CLIP_DRAG_CURSOR_ATTR)).toBe(false);
    expect(second.getAttribute(CLIP_DRAG_CURSOR_ATTR)).toBe("copy");
    clearActiveClipDragCursor();
  });
});

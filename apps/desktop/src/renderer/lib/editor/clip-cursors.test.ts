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
    expect(css).toContain(`:root[${CLIP_DRAG_CURSOR_ATTR}="loop"]`);
    expect(css).toContain(`:root[${CLIP_DRAG_CURSOR_ATTR}="trim"]`);
    expect(css).toContain(`:root[${CLIP_DRAG_CURSOR_ATTR}="move"]`);
  });

  it("sets and clears the active drag cursor attribute on the target element", () => {
    const attrs = new Map<string, string>();
    const target = {
      setAttribute: (name: string, value: string) => attrs.set(name, value),
      removeAttribute: (name: string) => attrs.delete(name),
    } as unknown as HTMLElement;

    applyActiveClipDragCursor("loop-end", target);
    expect(attrs.get(CLIP_DRAG_CURSOR_ATTR)).toBe("loop");

    applyActiveClipDragCursor("trim-end", target);
    expect(attrs.get(CLIP_DRAG_CURSOR_ATTR)).toBe("trim");

    applyActiveClipDragCursor("move", target);
    expect(attrs.get(CLIP_DRAG_CURSOR_ATTR)).toBe("move");

    clearActiveClipDragCursor(target);
    expect(attrs.has(CLIP_DRAG_CURSOR_ATTR)).toBe(false);
  });
});

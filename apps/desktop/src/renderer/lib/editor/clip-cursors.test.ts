import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  applyActiveClipDragCursor,
  clearActiveClipDragCursor,
  CLIP_DRAG_CURSOR_ATTR,
  CLIP_LOOP_CURSOR_SVG,
  CLIP_LOOP_CURSOR_VALUE,
  CLIP_TRIM_CURSOR_SVG,
  CLIP_TRIM_CURSOR_VALUE,
  resolveClipDragCursorKind,
} from "./clip-cursors";

describe("clip-cursors", () => {
  it("builds valid 24x24 SVG data-URI cursors with centered hotspot and ew-resize fallback", () => {
    expect(CLIP_LOOP_CURSOR_SVG).toContain("width='24' height='24'");
    expect(CLIP_TRIM_CURSOR_SVG).toContain("width='24' height='24'");
    expect(CLIP_LOOP_CURSOR_VALUE).toMatch(/^url\("data:image\/svg\+xml,.+"\) 12 12, ew-resize$/);
    expect(CLIP_TRIM_CURSOR_VALUE).toMatch(/^url\("data:image\/svg\+xml,.+"\) 12 12, ew-resize$/);
  });

  it("matches the --cursor-clip-loop and --cursor-clip-trim definitions in globals.css", () => {
    const css = readFileSync(
      resolve(__dirname, "../../globals.css"),
      "utf8",
    );
    expect(css).toContain(`--cursor-clip-loop: ${CLIP_LOOP_CURSOR_VALUE};`);
    expect(css).toContain(`--cursor-clip-trim: ${CLIP_TRIM_CURSOR_VALUE};`);
    expect(css).toContain(`:root[${CLIP_DRAG_CURSOR_ATTR}="loop"]`);
    expect(css).toContain(`:root[${CLIP_DRAG_CURSOR_ATTR}="trim"]`);
    expect(css).toContain(`:root[${CLIP_DRAG_CURSOR_ATTR}="move"]`);
  });

  it("maps every clip drag mode to the right global cursor kind", () => {
    expect(resolveClipDragCursorKind("loop-end")).toBe("loop");
    expect(resolveClipDragCursorKind("content-end")).toBe("trim");
    expect(resolveClipDragCursorKind("trim-start")).toBe("trim");
    expect(resolveClipDragCursorKind("trim-end")).toBe("trim");
    expect(resolveClipDragCursorKind("fade-in")).toBe("trim");
    expect(resolveClipDragCursorKind("fade-out")).toBe("trim");
    expect(resolveClipDragCursorKind("move")).toBe("move");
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

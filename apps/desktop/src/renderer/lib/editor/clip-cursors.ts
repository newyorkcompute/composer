import type { ClipDragMode } from "./clip-lane-selection";

export type ClipDragCursorKind = "loop" | "trim" | "move";

export const CLIP_DRAG_CURSOR_ATTR = "data-clip-drag-cursor";

export function resolveClipDragCursorKind(mode: ClipDragMode): ClipDragCursorKind {
  switch (mode) {
    case "loop-end":
      return "loop";
    case "content-end":
    case "trim-start":
    case "trim-end":
    case "fade-in":
    case "fade-out":
      return "trim";
    case "move":
      return "move";
  }
}

export function applyActiveClipDragCursor(
  mode: ClipDragMode,
  target: HTMLElement | null = typeof document !== "undefined" ? document.documentElement : null,
): void {
  if (!target) return;
  target.setAttribute(CLIP_DRAG_CURSOR_ATTR, resolveClipDragCursorKind(mode));
}

export function clearActiveClipDragCursor(
  target: HTMLElement | null = typeof document !== "undefined" ? document.documentElement : null,
): void {
  if (!target) return;
  target.removeAttribute(CLIP_DRAG_CURSOR_ATTR);
}

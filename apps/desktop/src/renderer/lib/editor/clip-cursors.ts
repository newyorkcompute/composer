import type { ClipDragMode } from "./clip-lane-selection";

export type ClipDragCursorKind = "loop" | "trim" | "move" | "copy";

/** A move becomes a copy while Option is held. */
type ClipDragCursorMode = ClipDragMode | "copy";

export const CLIP_DRAG_CURSOR_ATTR = "data-clip-drag-cursor";

export function resolveClipDragCursorKind(mode: ClipDragCursorMode): ClipDragCursorKind {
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
    case "copy":
      return mode;
  }
}

export function applyActiveClipDragCursor(
  mode: ClipDragCursorMode,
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

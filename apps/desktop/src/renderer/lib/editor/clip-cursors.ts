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

let cursorElement: HTMLElement | null = null;

/**
 * Shows the drag's cursor. `element` has to hold the pointer capture: the browser then takes
 * the cursor from it wherever the pointer is, so nothing else needs a new style.
 */
export function applyActiveClipDragCursor(mode: ClipDragCursorMode, element: HTMLElement): void {
  if (cursorElement !== element) clearActiveClipDragCursor();
  cursorElement = element;
  element.setAttribute(CLIP_DRAG_CURSOR_ATTR, resolveClipDragCursorKind(mode));
}

export function clearActiveClipDragCursor(): void {
  cursorElement?.removeAttribute(CLIP_DRAG_CURSOR_ATTR);
  cursorElement = null;
}

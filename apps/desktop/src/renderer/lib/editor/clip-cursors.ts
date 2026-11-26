import type { ClipDragMode } from "./clip-lane-selection";

export type ClipDragCursorKind = "loop" | "trim" | "move";

export const CLIP_DRAG_CURSOR_ATTR = "data-clip-drag-cursor";

/**
 * 24x24 high-contrast circular repeat-arrow cursor (dark halo + white stroke)
 * centered at hotspot (12, 12) for top-right clip looping.
 */
export const CLIP_LOOP_CURSOR_SVG =
  "<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24' fill='none'>" +
  "<path d='M18.3 13.7A6.5 6.5 0 1 1 17 7.8L17.8 8.6M17.8 4.4V8.6H13.6' stroke='#0b0c0e' stroke-width='4.2' stroke-linecap='round' stroke-linejoin='round'/>" +
  "<path d='M18.3 13.7A6.5 6.5 0 1 1 17 7.8L17.8 8.6M17.8 4.4V8.6H13.6' stroke='#ffffff' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/>" +
  "</svg>";

/**
 * 24x24 high-contrast horizontal clip-trim cursor (vertical boundary + opposing arrows)
 * centered at hotspot (12, 12) for bottom-right trim/extend and left trim-start.
 */
export const CLIP_TRIM_CURSOR_SVG =
  "<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24' fill='none'>" +
  "<path d='M12 5V19M8.5 12H4M6.5 9.5L4 12L6.5 14.5M15.5 12H20M17.5 9.5L20 12L17.5 14.5' stroke='#0b0c0e' stroke-width='3.8' stroke-linecap='round' stroke-linejoin='round'/>" +
  "<path d='M12 5V19M8.5 12H4M6.5 9.5L4 12L6.5 14.5M15.5 12H20M17.5 9.5L20 12L17.5 14.5' stroke='#ffffff' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/>" +
  "</svg>";

function encodeCursorSvgDataUri(svg: string): string {
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export const CLIP_LOOP_CURSOR_VALUE = `url("${encodeCursorSvgDataUri(CLIP_LOOP_CURSOR_SVG)}") 12 12, ew-resize`;
export const CLIP_TRIM_CURSOR_VALUE = `url("${encodeCursorSvgDataUri(CLIP_TRIM_CURSOR_SVG)}") 12 12, ew-resize`;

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

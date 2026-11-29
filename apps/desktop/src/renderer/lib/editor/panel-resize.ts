export const PIANO_ROLL_DEFAULT_HEIGHT = 200;
export const PIANO_ROLL_MIN_HEIGHT = 140;
export const PIANO_ROLL_ABSOLUTE_MAX_HEIGHT = 520;
export const PIANO_ROLL_COLLAPSED_HEIGHT = 40;

export const COMPOSER_PANEL_DEFAULT_OPEN = false;

export const BROWSER_PANEL_DEFAULT_OPEN = true;
export const BROWSER_PANEL_DEFAULT_WIDTH = 420;
export const BROWSER_PANEL_MIN_WIDTH = 320;
export const BROWSER_PANEL_MAX_WIDTH_CAP = 640;
/** Room left for track headers plus a usable clip lane. */
export const BROWSER_PANEL_ARRANGEMENT_MIN_WIDTH = 520;
export const COMPOSER_PANEL_DEFAULT_WIDTH = 360;
export const COMPOSER_PANEL_MIN_WIDTH = 320;
export const COMPOSER_PANEL_MAX_WIDTH_CAP = 640;
export const COMPOSER_PANEL_EDITOR_MIN_WIDTH = 480;
export const COMPOSER_PANEL_MAX_VW_RATIO = 0.55;

export const COMPOSER_PANEL_MOBILE_MIN_HEIGHT = 180;
export const COMPOSER_PANEL_MOBILE_MAX_VH_RATIO = 0.65;
export const COMPOSER_PANEL_MOBILE_DEFAULT_VH_RATIO = 0.4;

export const COMPOSER_LAYOUT_BREAKPOINT = 680;
/** Viewport width where the browser stacks above the arrangement. Matches the 900px media query. */
export const BROWSER_LAYOUT_BREAKPOINT = 900;

export const TRACK_HEADER_DEFAULT_WIDTH = 200;
export const TRACK_HEADER_MIN_WIDTH = 160;
export const TRACK_HEADER_CLIP_MIN_WIDTH = 320;
export const TRACK_HEADER_MAX_WIDTH_CAP = 480;

export const EDITOR_SHELL_CSS_VARS = {
  composerPanelWidth: "--composer-panel-width",
  composerPanelMobileHeight: "--composer-panel-mobile-height",
  browserPanelWidth: "--browser-panel-width",
  pianoRollHeight: "--piano-roll-height",
  trackHeaderWidth: "--track-header-width",
} as const;

export const RESIZE_KEYBOARD_STEP = 8;
export const RESIZE_KEYBOARD_SHIFT_STEP = 24;

export type ResizeOrientation = "horizontal" | "vertical";
export type ResizeEdge = "start" | "end";

export function clampDimension(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Top-edge vertical drag: upward pointer movement increases size. */
export function applyVerticalTopEdgeDrag(
  current: number,
  deltaY: number,
  min: number,
  max: number,
): number {
  return clampDimension(current - deltaY, min, max);
}

/** Left-edge horizontal drag: leftward pointer movement increases size. */
export function applyHorizontalLeftEdgeDrag(
  current: number,
  deltaX: number,
  min: number,
  max: number,
): number {
  return clampDimension(current - deltaX, min, max);
}

/** Right-edge horizontal drag: rightward pointer movement increases size. */
export function applyHorizontalRightEdgeDrag(
  current: number,
  deltaX: number,
  min: number,
  max: number,
): number {
  return clampDimension(current + deltaX, min, max);
}

export function applySeparatorKeyboardResize(
  current: number,
  key: string,
  shiftKey: boolean,
  orientation: ResizeOrientation,
  min: number,
  max: number,
  edge: ResizeEdge = "start",
): number | null {
  const step = shiftKey ? RESIZE_KEYBOARD_SHIFT_STEP : RESIZE_KEYBOARD_STEP;

  if (orientation === "horizontal") {
    if (key === "ArrowUp") return clampDimension(current + step, min, max);
    if (key === "ArrowDown") return clampDimension(current - step, min, max);
  } else if (edge === "start") {
    if (key === "ArrowLeft") return clampDimension(current + step, min, max);
    if (key === "ArrowRight") return clampDimension(current - step, min, max);
  } else {
    if (key === "ArrowRight") return clampDimension(current + step, min, max);
    if (key === "ArrowLeft") return clampDimension(current - step, min, max);
  }

  if (key === "Home") return min;
  if (key === "End") return max;
  return null;
}

export function pianoRollBounds(viewportHeight: number) {
  const max = clampDimension(
    viewportHeight * 0.6,
    PIANO_ROLL_MIN_HEIGHT,
    PIANO_ROLL_ABSOLUTE_MAX_HEIGHT,
  );
  return {
    min: PIANO_ROLL_MIN_HEIGHT,
    max,
    default: PIANO_ROLL_DEFAULT_HEIGHT,
  };
}

export function composerPanelDesktopBounds(viewportWidth: number) {
  const min = COMPOSER_PANEL_MIN_WIDTH;
  const byEditor = viewportWidth - COMPOSER_PANEL_EDITOR_MIN_WIDTH;
  const byVw = viewportWidth * COMPOSER_PANEL_MAX_VW_RATIO;
  const max = Math.max(
    min,
    Math.min(COMPOSER_PANEL_MAX_WIDTH_CAP, byEditor, byVw),
  );
  return {
    min,
    max,
    default: clampDimension(COMPOSER_PANEL_DEFAULT_WIDTH, min, max),
  };
}

export function browserPanelBounds(editorMainWidth: number) {
  const min = BROWSER_PANEL_MIN_WIDTH;
  const max = Math.max(
    min,
    Math.min(
      BROWSER_PANEL_MAX_WIDTH_CAP,
      editorMainWidth - BROWSER_PANEL_ARRANGEMENT_MIN_WIDTH,
    ),
  );
  return {
    min,
    max,
    default: clampDimension(BROWSER_PANEL_DEFAULT_WIDTH, min, max),
  };
}

export function trackHeaderBounds(editorMainWidth: number) {
  const min = TRACK_HEADER_MIN_WIDTH;
  const byEditor = editorMainWidth - TRACK_HEADER_CLIP_MIN_WIDTH;
  const max = Math.max(
    min,
    Math.min(TRACK_HEADER_MAX_WIDTH_CAP, byEditor),
  );
  return {
    min,
    max,
    default: clampDimension(TRACK_HEADER_DEFAULT_WIDTH, min, max),
  };
}

export function composerPanelMobileBounds(viewportHeight: number) {
  const min = COMPOSER_PANEL_MOBILE_MIN_HEIGHT;
  const max = Math.max(min, viewportHeight * COMPOSER_PANEL_MOBILE_MAX_VH_RATIO);
  const defaultHeight = clampDimension(
    Math.round(viewportHeight * COMPOSER_PANEL_MOBILE_DEFAULT_VH_RATIO),
    min,
    max,
  );
  return {
    min,
    max,
    default: defaultHeight,
  };
}

export function clampToBounds(
  value: number,
  bounds: { min: number; max: number },
): number {
  return clampDimension(value, bounds.min, bounds.max);
}

export function formatPanelCssVarValue(valuePx: number): string {
  return `${valuePx}px`;
}

export function setEditorShellCssVar(
  shell: HTMLElement | null,
  varName: string,
  valuePx: number,
): void {
  if (!shell) return;
  shell.style.setProperty(varName, formatPanelCssVarValue(valuePx));
}

/** Layout height for the piano-roll drawer; collapsed height never mutates expanded storage. */
export function effectivePianoRollHeight(
  expandedHeight: number,
  collapsed: boolean,
  bounds: { min: number; max: number },
): number {
  if (collapsed) return PIANO_ROLL_COLLAPSED_HEIGHT;
  return clampToBounds(expandedHeight, bounds);
}

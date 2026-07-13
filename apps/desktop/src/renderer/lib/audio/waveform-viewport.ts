/** Pure viewport / canvas sizing helpers for partially visible waveform clips. */

/** Conservative browser canvas dimension limit (varies by GPU; stay well under). */
export const MAX_CANVAS_DIMENSION = 16_384;

/** Cap timeline waveform backing-store density on high-DPR displays. */
export const MAX_TIMELINE_WAVEFORM_DPR = 2;

export type Rect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type ViewportIntersection = {
  /** Visible region relative to the container's left edge, in CSS pixels. */
  visibleLeft: number;
  visibleWidth: number;
  visibleHeight: number;
  /** True when any portion of the container intersects the viewport. */
  isIntersecting: boolean;
};

export type SourceVisibleWindow = {
  sourceStartSeconds: number;
  sourceEndSeconds: number;
  pixelsWide: number;
  /** Audible region relative to the visible canvas tile, in CSS pixels. */
  audibleLeft: number;
  audibleWidth: number;
};

/**
 * Intersect a container rect with the browser viewport.
 * `viewport` is typically `{ left: 0, top: 0, width: innerWidth, height: innerHeight }`.
 */
export function intersectWithViewport(
  container: Rect,
  viewport: Rect,
): ViewportIntersection {
  const containerRight = container.left + container.width;
  const containerBottom = container.top + container.height;
  const viewportRight = viewport.left + viewport.width;
  const viewportBottom = viewport.top + viewport.height;

  const intersectLeft = Math.max(container.left, viewport.left);
  const intersectTop = Math.max(container.top, viewport.top);
  const intersectRight = Math.min(containerRight, viewportRight);
  const intersectBottom = Math.min(containerBottom, viewportBottom);

  const visibleWidth = Math.max(0, intersectRight - intersectLeft);
  const visibleHeight = Math.max(0, intersectBottom - intersectTop);
  const visibleLeft = Math.max(0, intersectLeft - container.left);

  return {
    visibleLeft,
    visibleWidth,
    visibleHeight,
    isIntersecting: visibleWidth > 0 && visibleHeight > 0,
  };
}

/** Map a visible horizontal slice of the drawable region to a source time window. */
export function mapVisibleRegionToSource(
  visibleLeft: number,
  visibleWidth: number,
  drawWidth: number,
  sourceStartSeconds: number,
  sourceEndSeconds: number,
): SourceVisibleWindow {
  const sourceDuration = Math.max(0, sourceEndSeconds - sourceStartSeconds);
  if (drawWidth <= 0 || visibleWidth <= 0 || sourceDuration <= 0) {
    return {
      sourceStartSeconds,
      sourceEndSeconds: sourceStartSeconds,
      pixelsWide: 0,
      audibleLeft: 0,
      audibleWidth: 0,
    };
  }

  const visibleRight = visibleLeft + visibleWidth;
  const audibleStart = Math.max(0, visibleLeft);
  const audibleEnd = Math.max(audibleStart, Math.min(visibleRight, drawWidth));
  const audibleWidth = Math.max(0, audibleEnd - audibleStart);

  if (audibleWidth <= 0) {
    const sourceAtEdge = visibleLeft >= drawWidth ? sourceEndSeconds : sourceStartSeconds;
    return {
      sourceStartSeconds: sourceAtEdge,
      sourceEndSeconds: sourceAtEdge,
      pixelsWide: 0,
      audibleLeft: 0,
      audibleWidth: 0,
    };
  }

  const startFraction = audibleStart / drawWidth;
  const endFraction = audibleEnd / drawWidth;

  return {
    sourceStartSeconds: sourceStartSeconds + sourceDuration * startFraction,
    sourceEndSeconds: sourceStartSeconds + sourceDuration * endFraction,
    pixelsWide: Math.max(1, Math.floor(audibleWidth)),
    audibleLeft: audibleStart - visibleLeft,
    audibleWidth,
  };
}

export type CanvasLayout = {
  cssLeft: number;
  cssWidth: number;
  cssHeight: number;
  canvasWidth: number;
  canvasHeight: number;
  dpr: number;
};

/**
 * Compute a DPR-backed canvas layout for only the visible horizontal slice.
 * Caps backing-store dimensions to stay within browser canvas limits.
 */
export function computeCanvasLayout(
  visibleLeft: number,
  visibleWidth: number,
  cssHeight: number,
  devicePixelRatio: number,
  maxDimension = MAX_CANVAS_DIMENSION,
): CanvasLayout {
  const dpr = Math.min(Math.max(1, devicePixelRatio), MAX_TIMELINE_WAVEFORM_DPR);
  const cssWidth = Math.max(0, visibleWidth);
  const safeHeight = Math.max(0, cssHeight);

  if (cssWidth <= 0 || safeHeight <= 0) {
    return {
      cssLeft: visibleLeft,
      cssWidth: 0,
      cssHeight: safeHeight,
      canvasWidth: 0,
      canvasHeight: 0,
      dpr,
    };
  }

  let canvasWidth = Math.max(1, Math.floor(cssWidth * dpr));
  let canvasHeight = Math.max(1, Math.floor(safeHeight * dpr));

  if (canvasWidth > maxDimension || canvasHeight > maxDimension) {
    const scale = Math.min(maxDimension / canvasWidth, maxDimension / canvasHeight);
    canvasWidth = Math.max(1, Math.floor(canvasWidth * scale));
    canvasHeight = Math.max(1, Math.floor(canvasHeight * scale));
  }

  return {
    cssLeft: visibleLeft,
    cssWidth,
    cssHeight: safeHeight,
    canvasWidth,
    canvasHeight,
    dpr,
  };
}

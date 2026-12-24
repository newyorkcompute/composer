import { clampBeat, pxToBeat } from "@/lib/editor/zoom";

/**
 * Map a pointer drop position within the clip scroll viewport to a timeline beat.
 * Returns null when the pointer is outside the clip lane.
 */
export function beatFromClipScrollDrop(
  clientX: number,
  clientY: number,
  clipScroll: Pick<HTMLElement, "getBoundingClientRect" | "scrollLeft">,
  pixelsPerBeat: number,
  maxBeat: number,
): number | null {
  const rect = clipScroll.getBoundingClientRect();
  if (
    clientX < rect.left ||
    clientX > rect.right ||
    clientY < rect.top ||
    clientY > rect.bottom
  ) {
    return null;
  }

  const contentPx = clientX - rect.left + clipScroll.scrollLeft;
  return clampBeat(pxToBeat(Math.max(0, contentPx), pixelsPerBeat), maxBeat);
}

/**
 * Map a pointer Y within a track/clip scroll viewport to an arrangement row index.
 * Returns null when outside the viewport or below/above existing rows
 * (caller should create a new track).
 */
export function rowIndexFromScrollDrop(
  clientY: number,
  scroll: Pick<HTMLElement, "getBoundingClientRect" | "scrollTop">,
  trackRowHeight: number,
  rowCount: number,
): number | null {
  if (trackRowHeight <= 0 || rowCount <= 0) return null;

  const rect = scroll.getBoundingClientRect();
  if (clientY < rect.top || clientY > rect.bottom) return null;

  const contentPy = clientY - rect.top + scroll.scrollTop;
  if (contentPy < 0) return null;

  const index = Math.floor(contentPy / trackRowHeight);
  if (index < 0 || index >= rowCount) return null;
  return index;
}

export type DropImportPlacement = {
  /** Snapped/clamped beat when dropped over the clip lane; otherwise null. */
  startBeat: number | null;
  /**
   * Row under the pointer when dropped over arrangement rows.
   * null means outside existing rows (create a new track).
   */
  rowIndex: number | null;
  /** True when the pointer was over the clip or track scroll areas. */
  overArrangement: boolean;
};

export function resolveDropImportPlacement(
  clientX: number,
  clientY: number,
  options: {
    clipScroll: Pick<
      HTMLElement,
      "getBoundingClientRect" | "scrollLeft" | "scrollTop"
    > | null;
    trackScroll: Pick<HTMLElement, "getBoundingClientRect" | "scrollTop"> | null;
    pixelsPerBeat: number;
    trackRowHeight: number;
    maxBeat: number;
    rowCount: number;
  },
): DropImportPlacement {
  const {
    clipScroll,
    trackScroll,
    pixelsPerBeat,
    trackRowHeight,
    maxBeat,
    rowCount,
  } = options;

  const startBeat = clipScroll
    ? beatFromClipScrollDrop(clientX, clientY, clipScroll, pixelsPerBeat, maxBeat)
    : null;

  const rowIndexFromClip = clipScroll
    ? rowIndexFromScrollDrop(clientY, clipScroll, trackRowHeight, rowCount)
    : null;
  const rowIndexFromTrackHeader = trackScroll
    ? rowIndexFromScrollDrop(clientY, trackScroll, trackRowHeight, rowCount)
    : null;

  const overClip =
    clipScroll !== null &&
    (() => {
      const rect = clipScroll.getBoundingClientRect();
      return (
        clientX >= rect.left &&
        clientX <= rect.right &&
        clientY >= rect.top &&
        clientY <= rect.bottom
      );
    })();
  const overTrackHeader =
    trackScroll !== null &&
    (() => {
      const rect = trackScroll.getBoundingClientRect();
      return (
        clientX >= rect.left &&
        clientX <= rect.right &&
        clientY >= rect.top &&
        clientY <= rect.bottom
      );
    })();

  return {
    startBeat,
    rowIndex: rowIndexFromClip ?? rowIndexFromTrackHeader,
    overArrangement: overClip || overTrackHeader,
  };
}

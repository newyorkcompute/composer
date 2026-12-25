import type { PointerClient } from "./window-pointer-session";

const EDGE_PX = 32;
const MAX_PX_PER_SECOND = 900;

/** -1 to 1: how hard a pointer at `position` pushes against the ends of the view. */
export function edgePush(position: number, start: number, end: number): number {
  const edge = Math.min(EDGE_PX, (end - start) / 4);
  if (position < start + edge) return Math.max(-1, (position - start - edge) / edge);
  if (position > end - edge) return Math.min(1, (position - end + edge) / edge);
  return 0;
}

export interface EdgeAutoScroll {
  /** Tell it where the pointer is. */
  update: (pointer: PointerClient) => void;
  stop: () => void;
}

/**
 * Scrolls `element` for as long as a drag holds the pointer at one of its edges. A drag
 * that starts at an edge scrolls only once the pointer has been away from it.
 */
export function createEdgeAutoScroll(
  element: HTMLElement,
  { vertical, onScroll }: { vertical: boolean; onScroll: () => void },
): EdgeAutoScroll {
  let push = { x: 0, y: 0 };
  let hasLeftEdge = { x: false, y: false };
  let frame: number | null = null;
  let lastMs = 0;

  const stop = () => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
  };

  const step = (nowMs: number) => {
    const distance = (Math.min(50, nowMs - lastMs) / 1000) * MAX_PX_PER_SECOND;
    lastMs = nowMs;
    const { scrollLeft, scrollTop } = element;
    element.scrollLeft += push.x * distance;
    element.scrollTop += push.y * distance;
    if (element.scrollLeft !== scrollLeft || element.scrollTop !== scrollTop) onScroll();
    frame = requestAnimationFrame(step);
  };

  return {
    stop,
    update({ clientX, clientY }) {
      const { left, right, top, bottom } = element.getBoundingClientRect();
      const x = edgePush(clientX, left, right);
      const y = vertical ? edgePush(clientY, top, bottom) : 0;
      hasLeftEdge = { x: hasLeftEdge.x || x === 0, y: hasLeftEdge.y || y === 0 };
      push = { x: hasLeftEdge.x ? x : 0, y: hasLeftEdge.y ? y : 0 };
      if (push.x === 0 && push.y === 0) {
        stop();
      } else if (frame === null) {
        lastMs = performance.now();
        frame = requestAnimationFrame(step);
      }
    },
  };
}

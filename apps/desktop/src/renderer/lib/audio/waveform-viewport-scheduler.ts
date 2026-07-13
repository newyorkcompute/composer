type ViewportListener = () => void;

const listeners = new Set<ViewportListener>();
let rafId: number | null = null;
let listenersAttached = false;

function flush(): void {
  rafId = null;
  for (const listener of listeners) {
    listener();
  }
}

function scheduleFlush(): void {
  if (rafId !== null) return;
  rafId = requestAnimationFrame(flush);
}

function onViewportEvent(): void {
  scheduleFlush();
}

function attachListeners(): void {
  if (listenersAttached) return;
  listenersAttached = true;
  window.addEventListener("scroll", onViewportEvent, true);
  window.addEventListener("resize", onViewportEvent);
}

function detachListeners(): void {
  if (!listenersAttached) return;
  listenersAttached = false;
  window.removeEventListener("scroll", onViewportEvent, true);
  window.removeEventListener("resize", onViewportEvent);
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

/** Subscribe to coalesced window scroll/resize updates (one flush per animation frame). */
export function subscribeWaveformViewport(listener: ViewportListener): () => void {
  listeners.add(listener);
  attachListeners();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      detachListeners();
    }
  };
}

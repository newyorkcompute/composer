export type PointerClientXCoalescer = {
  queue: (clientX: number) => void;
  flush: (clientX: number) => void;
  cancel: () => void;
  dispose: () => void;
};

/** RAF-coalesced pointer clientX updates (scrub, cycle drag, etc.). */
export function createPointerClientXCoalescer(
  apply: (clientX: number) => void,
): PointerClientXCoalescer {
  let pendingClientX: number | null = null;
  let rafId: number | null = null;

  const cancel = () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    pendingClientX = null;
  };

  const flush = (clientX: number) => {
    cancel();
    apply(clientX);
  };

  const queue = (clientX: number) => {
    pendingClientX = clientX;
    if (rafId !== null) return;

    rafId = requestAnimationFrame(() => {
      rafId = null;
      const nextClientX = pendingClientX;
      pendingClientX = null;
      if (nextClientX !== null) {
        apply(nextClientX);
      }
    });
  };

  return {
    queue,
    flush,
    cancel,
    dispose: cancel,
  };
}

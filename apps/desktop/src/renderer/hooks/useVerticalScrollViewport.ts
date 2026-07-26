import { useLayoutEffect, useRef, useState, type RefObject } from "react";

export type VerticalScrollViewport = {
  scrollTop: number;
  viewportHeight: number;
};

function bindScrollElementViewport(
  scrollEl: HTMLElement,
  scheduleUpdate: () => void,
): () => void {
  scrollEl.addEventListener("scroll", scheduleUpdate, { passive: true });
  const resizeObserver = new ResizeObserver(scheduleUpdate);
  resizeObserver.observe(scrollEl);
  return () => {
    scrollEl.removeEventListener("scroll", scheduleUpdate);
    resizeObserver.disconnect();
  };
}

type UseVerticalScrollViewportOptions = {
  scrollRef: RefObject<HTMLElement | null>;
  /** Re-attach and re-measure when this value changes (e.g. panel collapse). */
  measureKey?: unknown;
};

/** RAF-coalesced vertical scroll viewport metrics for virtualized piano-roll rows. */
export function useVerticalScrollViewport({
  scrollRef,
  measureKey,
}: UseVerticalScrollViewportOptions): VerticalScrollViewport {
  const [viewport, setViewport] = useState<VerticalScrollViewport>({
    scrollTop: 0,
    viewportHeight: 0,
  });
  const rafRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    let cancelled = false;
    let detach: (() => void) | null = null;

    const update = () => {
      const scrollEl = scrollRef.current;
      if (!scrollEl) return;
      setViewport((prev) => {
        const next = {
          scrollTop: scrollEl.scrollTop,
          viewportHeight: scrollEl.clientHeight,
        };
        if (
          prev.scrollTop === next.scrollTop &&
          prev.viewportHeight === next.viewportHeight
        ) {
          return prev;
        }
        return next;
      });
    };

    const scheduleUpdate = () => {
      const scrollEl = scrollRef.current;
      if (scrollEl?.dataset.zoomPreview === "true") return;
      if (rafRef.current !== null) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        update();
      });
    };

    const attach = () => {
      const scrollEl = scrollRef.current;
      if (!scrollEl) {
        if (!cancelled) {
          rafRef.current = requestAnimationFrame(() => {
            rafRef.current = null;
            attach();
          });
        }
        return;
      }

      update();
      detach = bindScrollElementViewport(scrollEl, scheduleUpdate);
    };

    attach();

    return () => {
      cancelled = true;
      detach?.();
      detach = null;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [scrollRef, measureKey]);

  return viewport;
}

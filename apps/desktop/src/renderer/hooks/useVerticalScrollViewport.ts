import { useLayoutEffect, useRef, useState, type RefObject } from "react";

export type VerticalScrollViewport = {
  scrollTop: number;
  viewportHeight: number;
};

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
    let scrollEl: HTMLElement | null = null;
    let resizeObserver: ResizeObserver | null = null;

    const update = () => {
      if (!scrollEl) return;
      setViewport((prev) => {
        const next = {
          scrollTop: scrollEl!.scrollTop,
          viewportHeight: scrollEl!.clientHeight,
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
      if (scrollEl?.dataset.zoomPreview === "true") return;
      if (rafRef.current !== null) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        update();
      });
    };

    const attach = () => {
      scrollEl = scrollRef.current;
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
      scrollEl.addEventListener("scroll", scheduleUpdate, { passive: true });
      resizeObserver = new ResizeObserver(scheduleUpdate);
      resizeObserver.observe(scrollEl);
    };

    attach();

    return () => {
      cancelled = true;
      if (scrollEl) {
        scrollEl.removeEventListener("scroll", scheduleUpdate);
      }
      resizeObserver?.disconnect();
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [scrollRef, measureKey]);

  return viewport;
}

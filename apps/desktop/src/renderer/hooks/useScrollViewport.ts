import { useLayoutEffect, useRef, useState, type RefObject } from "react";

export type ScrollViewport = {
  scrollLeft: number;
  scrollTop: number;
  viewportWidth: number;
  viewportHeight: number;
};

type UseScrollViewportOptions = {
  scrollRef: RefObject<HTMLElement | null>;
  /** Re-attach and re-measure when this value changes (e.g. panel collapse). */
  measureKey?: unknown;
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

/** What a scroll area shows, read at most once a frame, for virtualized content. */
export function useScrollViewport({
  scrollRef,
  measureKey,
}: UseScrollViewportOptions): ScrollViewport {
  const [viewport, setViewport] = useState<ScrollViewport>({
    scrollLeft: 0,
    scrollTop: 0,
    viewportWidth: 0,
    viewportHeight: 0,
  });
  const rafRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    let detach: (() => void) | null = null;

    const update = () => {
      const scrollEl = scrollRef.current;
      if (!scrollEl) return;
      setViewport((prev) => {
        const next = {
          scrollLeft: scrollEl.scrollLeft,
          scrollTop: scrollEl.scrollTop,
          viewportWidth: scrollEl.clientWidth,
          viewportHeight: scrollEl.clientHeight,
        };
        if (
          prev.scrollLeft === next.scrollLeft &&
          prev.scrollTop === next.scrollTop &&
          prev.viewportWidth === next.viewportWidth &&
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
        rafRef.current = requestAnimationFrame(() => {
          rafRef.current = null;
          attach();
        });
        return;
      }

      update();
      detach = bindScrollElementViewport(scrollEl, scheduleUpdate);
    };

    attach();

    return () => {
      detach?.();
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [scrollRef, measureKey]);

  return viewport;
}

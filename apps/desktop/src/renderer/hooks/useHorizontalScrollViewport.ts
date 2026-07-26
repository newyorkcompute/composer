import { useLayoutEffect, useRef, useState, type RefObject } from "react";

export type HorizontalScrollViewport = {
  scrollLeft: number;
  viewportWidth: number;
};

type UseHorizontalScrollViewportOptions = {
  /** Direct scroll container ref (e.g. piano roll grid scroll). */
  scrollRef?: RefObject<HTMLElement | null>;
  /** Content element used to locate a scroll ancestor (e.g. timeline ruler). */
  contentRef?: RefObject<HTMLElement | null>;
  scrollParentSelector?: string;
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

function resolveScrollElement({
  scrollRef,
  contentRef,
  scrollParentSelector = ".editor-timeline-scroll",
}: UseHorizontalScrollViewportOptions): HTMLElement | null {
  if (scrollRef?.current) return scrollRef.current;
  const content = contentRef?.current;
  if (!content) return null;
  return content.closest(scrollParentSelector) ?? content.parentElement;
}

/** RAF-coalesced horizontal scroll viewport metrics for virtualized timeline content. */
export function useHorizontalScrollViewport(
  options: UseHorizontalScrollViewportOptions,
): HorizontalScrollViewport {
  const [viewport, setViewport] = useState<HorizontalScrollViewport>({
    scrollLeft: 0,
    viewportWidth: 0,
  });
  const rafRef = useRef<number | null>(null);
  const optionsRef = useRef(options);
  useLayoutEffect(() => {
    optionsRef.current = options;
  });

  useLayoutEffect(() => {
    let cancelled = false;
    let detach: (() => void) | null = null;

    const update = () => {
      const scrollEl = resolveScrollElement(optionsRef.current);
      if (!scrollEl) return;
      setViewport((prev) => {
        const next = {
          scrollLeft: scrollEl.scrollLeft,
          viewportWidth: scrollEl.clientWidth,
        };
        if (
          prev.scrollLeft === next.scrollLeft &&
          prev.viewportWidth === next.viewportWidth
        ) {
          return prev;
        }
        return next;
      });
    };

    const scheduleUpdate = () => {
      const scrollEl = resolveScrollElement(optionsRef.current);
      if (scrollEl?.dataset.zoomPreview === "true") return;
      if (rafRef.current !== null) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        update();
      });
    };

    const attach = () => {
      const scrollEl = resolveScrollElement(optionsRef.current);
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
  }, [options.contentRef, options.scrollRef, options.scrollParentSelector]);

  return viewport;
}

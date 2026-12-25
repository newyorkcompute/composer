import { useLayoutEffect, useState, type RefObject } from "react";
import type { BarRange } from "@composer/song";
import { visibleBarRange } from "@/lib/editor/viewport-window";
import { rulerLabelStep } from "@/lib/editor/zoom";

type VisibleRulerBars = { barRange: BarRange; labelStep: number };

/**
 * The bars in view on the timeline ruler, and how many bars apart to number them.
 * The zoom comes from the ruler's drawn width, so both keep up during a zoom preview.
 */
export function useVisibleRulerBars(
  rulerRef: RefObject<HTMLElement | null>,
  beatsPerBar: number,
  lengthBars: number,
): VisibleRulerBars {
  const [visible, setVisible] = useState<VisibleRulerBars>({
    barRange: { startBar: 0, endBar: 0 },
    labelStep: 1,
  });

  useLayoutEffect(() => {
    const ruler = rulerRef.current;
    const scrollElement = ruler?.closest<HTMLElement>(".editor-timeline-scroll");
    if (!ruler || !scrollElement) return;

    const update = () => {
      const pixelsPerBar = ruler.getBoundingClientRect().width / lengthBars;
      const barRange = visibleBarRange(
        scrollElement.scrollLeft,
        scrollElement.clientWidth,
        pixelsPerBar / beatsPerBar,
        beatsPerBar,
        lengthBars,
      );
      const labelStep = rulerLabelStep(pixelsPerBar);
      setVisible((previous) =>
        previous.labelStep === labelStep &&
        previous.barRange.startBar === barRange.startBar &&
        previous.barRange.endBar === barRange.endBar
          ? previous
          : { barRange, labelStep },
      );
    };

    update();
    scrollElement.addEventListener("scroll", update, { passive: true });
    const resizeObserver = new ResizeObserver(update);
    resizeObserver.observe(scrollElement);
    resizeObserver.observe(ruler);
    return () => {
      scrollElement.removeEventListener("scroll", update);
      resizeObserver.disconnect();
    };
  }, [rulerRef, beatsPerBar, lengthBars]);

  return visible;
}

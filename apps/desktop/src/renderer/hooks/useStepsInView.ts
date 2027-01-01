import type { RefObject } from "react";
import { useScrollViewport } from "@/hooks/useScrollViewport";

/** As small as a step can be and still be easy to click. A longer beat scrolls. */
const MIN_STEP_WIDTH = 24;
/** Steps drawn on either side of the ones in view. */
const OVERSCAN_STEPS = 8;

/** How wide a step is, and which ones to draw. */
export function useStepsInView(
  scrollRef: RefObject<HTMLDivElement | null>,
  stepCount: number,
  namesWidth: number,
) {
  const { scrollLeft, viewportWidth } = useScrollViewport({ scrollRef });
  const stepWidth = Math.max(MIN_STEP_WIDTH, (viewportWidth - namesWidth) / stepCount);
  const firstStep = Math.max(0, Math.floor(scrollLeft / stepWidth) - OVERSCAN_STEPS);
  const lastInView = Math.ceil((scrollLeft + viewportWidth) / stepWidth) + OVERSCAN_STEPS;
  const endStep = viewportWidth === 0 ? stepCount : Math.min(stepCount, lastInView);
  const stepsInView = Array.from(
    { length: Math.max(0, endStep - firstStep) },
    (_, index) => firstStep + index,
  );
  return { stepWidth, stepsInView };
}

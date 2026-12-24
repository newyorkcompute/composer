import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { stepZoom, zoomPercent } from "@/lib/editor/zoom";
import { useHorizontalScrollViewport } from "./useHorizontalScrollViewport";

/** Wide enough to tell neighboring sixteenths apart. */
const COMFORTABLE_PIXELS_PER_BEAT = 64;
const MAX_PIXELS_PER_BEAT = 1200;
const ZOOM_STEP = 1.5;

/** Zoom for one clip, starting with all of it in view unless that is too narrow. */
export function useClipTimingZoom(
  scrollRef: RefObject<HTMLDivElement | null>,
  durationBeats: number,
) {
  const { scrollLeft, viewportWidth } = useHorizontalScrollViewport({ scrollRef });
  const fitted = viewportWidth / durationBeats;
  const normal = Math.max(COMFORTABLE_PIXELS_PER_BEAT, fitted);
  const [chosen, setChosen] = useState<number | null>(null);
  const pixelsPerBeat = Math.max(fitted, chosen ?? normal);

  /** The beat that stays where it is on screen while the zoom changes. */
  const anchor = useRef({ beat: 0, x: 0 });
  useLayoutEffect(() => {
    const { beat, x } = anchor.current;
    if (scrollRef.current) scrollRef.current.scrollLeft = beat * pixelsPerBeat - x;
  }, [pixelsPerBeat, scrollRef]);

  const zoomTo = (next: number | null, focusBeat: number | null) => {
    const centerX = viewportWidth / 2;
    const focusX = focusBeat === null ? -1 : focusBeat * pixelsPerBeat - scrollLeft;
    const isFocusInView = focusX >= 0 && focusX <= viewportWidth;
    const x = isFocusInView ? focusX : centerX;
    anchor.current = { beat: (scrollLeft + x) / pixelsPerBeat, x };
    setChosen(next);
  };

  return {
    pixelsPerBeat,
    scrollLeft,
    viewportWidth,
    percent: zoomPercent(pixelsPerBeat, normal),
    /** Keeps `focusBeat` still if it is in view, and the middle if not. */
    zoom: (direction: "in" | "out", focusBeat: number | null) =>
      zoomTo(
        stepZoom(pixelsPerBeat, direction, fitted, MAX_PIXELS_PER_BEAT, ZOOM_STEP),
        focusBeat,
      ),
    reset: (focusBeat: number | null) => zoomTo(null, focusBeat),
  };
}

export type ClipTimingZoom = ReturnType<typeof useClipTimingZoom>;

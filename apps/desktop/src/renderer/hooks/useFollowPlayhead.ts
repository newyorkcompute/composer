"use client";

import { useEffect, type RefObject } from "react";
import { audioEngine } from "@/lib/audio/audio-engine";
import {
  followPlayheadScrollLeft,
  type PlayheadSighting,
} from "@/lib/editor/follow-playhead";
import { beatToPx } from "@/lib/editor/zoom";
import type { ImperativePlayheadOptions } from "./useImperativePlayhead";

/** Scrolls sideways to keep the playhead in view, but never under a pressed pointer. */
export function useFollowPlayhead(
  scrollRef: RefObject<HTMLElement | null>,
  {
    pixelsPerBeat,
    mapBeat,
    coveredPx = 0,
  }: Pick<ImperativePlayheadOptions, "pixelsPerBeat" | "mapBeat"> & {
    /** Width of anything that stays in place over the scrolled content. */
    coveredPx?: number;
  },
): void {
  useEffect(() => {
    let previous: PlayheadSighting | null = null;
    let isPointerDown = false;
    const onPointer = (event: PointerEvent) => {
      isPointerDown = event.type === "pointerdown";
    };

    const unsubscribe = audioEngine.subscribe(({ state, currentBeat }) => {
      const scroll = scrollRef.current;
      if (isPointerDown || scroll?.dataset.zoomPreview) return;
      const beat = mapBeat ? mapBeat(currentBeat) : currentBeat;
      const last = previous;
      previous = beat === null ? null : { state, xPx: beatToPx(beat, pixelsPerBeat) };
      if (!scroll || !last || !previous) return;
      const scrollLeft = followPlayheadScrollLeft(last, previous, {
        scrollLeft: scroll.scrollLeft,
        widthPx: scroll.clientWidth - coveredPx,
      });
      if (scrollLeft !== null) scroll.scrollLeft = scrollLeft;
    });

    const pointerEvents = ["pointerdown", "pointerup", "pointercancel"] as const;
    for (const type of pointerEvents) {
      window.addEventListener(type, onPointer, { capture: true });
    }
    return () => {
      unsubscribe();
      for (const type of pointerEvents) {
        window.removeEventListener(type, onPointer, { capture: true });
      }
    };
  }, [coveredPx, mapBeat, pixelsPerBeat, scrollRef]);
}

"use client";

import { useLayoutEffect, type RefObject } from "react";
import { beatToPx, HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR } from "@/lib/editor/zoom";
import { playbackEngine } from "@/lib/audio/playback-engine";

export type ImperativePlayheadOptions = {
  pixelsPerBeat: number;
  mapBeat?: (projectBeat: number) => number | null;
  onBeat?: (projectBeat: number) => void;
};

/** X translation for imperative playheads; inherits clip-lane zoom preview scale when set. */
export function playheadTranslateX(basePx: number): string {
  return `calc(${basePx}px * var(${HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR}, 1))`;
}

export function playheadTransform(basePx: number): string {
  return `translate3d(${playheadTranslateX(basePx)}, 0, 0)`;
}

function paintPlayhead(
  el: HTMLElement,
  projectBeat: number,
  pixelsPerBeat: number,
  mapBeat?: (projectBeat: number) => number | null,
): void {
  const mappedBeat = mapBeat ? mapBeat(projectBeat) : projectBeat;
  if (mappedBeat === null) {
    el.style.visibility = "hidden";
    return;
  }
  el.style.visibility = "visible";
  el.style.transform = playheadTransform(beatToPx(mappedBeat, pixelsPerBeat));
}

/** Imperatively positions a playhead element from playbackEngine without React state. */
export function useImperativePlayhead(
  playheadRef: RefObject<HTMLElement | null>,
  { pixelsPerBeat, mapBeat, onBeat }: ImperativePlayheadOptions,
): void {
  useLayoutEffect(() => {
    const syncBeat = (projectBeat: number) => {
      const el = playheadRef.current;
      if (el) {
        paintPlayhead(el, projectBeat, pixelsPerBeat, mapBeat);
      }
      onBeat?.(projectBeat);
    };

    syncBeat(playbackEngine.getCurrentBeat());
    return playbackEngine.subscribe((snapshot) => {
      syncBeat(snapshot.currentBeat);
    });
  }, [playheadRef, pixelsPerBeat, mapBeat, onBeat]);
}

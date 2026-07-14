"use client";

import { useLayoutEffect, type RefObject } from "react";
import { beatToPx } from "@/lib/editor/zoom";
import { playbackEngine } from "@/lib/audio/playback-engine";

export type ImperativePlayheadOptions = {
  pixelsPerBeat: number;
  mapBeat?: (projectBeat: number) => number | null;
  onBeat?: (projectBeat: number) => void;
};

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
  el.style.transform = `translate3d(${beatToPx(mappedBeat, pixelsPerBeat)}px, 0, 0)`;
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

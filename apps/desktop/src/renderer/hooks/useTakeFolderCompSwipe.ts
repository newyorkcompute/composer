"use client";

import { useCallback, useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { findTakeFolderForClip } from "@composer/desktop/shared/take-folders";
import { useRafCoalescedWindowPointerSession } from "@/hooks/useRafCoalescedWindowPointerSession";
import { snapBeatForMode, type SnapMode } from "@/lib/editor/clip-edit";
import { pointerXToContentPx, pxToBeat } from "@/lib/editor/zoom";
import type { AudioClip, MidiClip, StoreAction, Track } from "@/lib/project";

export type UseTakeFolderCompSwipeOptions = {
  clipAreaRef: RefObject<HTMLElement | null>;
  dispatch: (action: StoreAction) => void;
  pixelsPerBeat: number;
  snapMode: SnapMode;
  beatsPerBar: number;
};

export function useTakeFolderCompSwipe({
  clipAreaRef,
  dispatch,
  pixelsPerBeat,
  snapMode,
  beatsPerBar,
}: UseTakeFolderCompSwipeOptions) {
  const beginWindowPointerSession = useRafCoalescedWindowPointerSession();
  const dispatchRef = useRef(dispatch);
  const pixelsPerBeatRef = useRef(pixelsPerBeat);
  const snapModeRef = useRef(snapMode);
  const beatsPerBarRef = useRef(beatsPerBar);

  useLayoutEffect(() => {
    dispatchRef.current = dispatch;
  });
  useLayoutEffect(() => {
    pixelsPerBeatRef.current = pixelsPerBeat;
  });
  useLayoutEffect(() => {
    snapModeRef.current = snapMode;
  });
  useLayoutEffect(() => {
    beatsPerBarRef.current = beatsPerBar;
  });

  const tryBeginCompSwipe = useCallback(
    (
      event: ReactPointerEvent<HTMLElement>,
      track: Track,
      clip: MidiClip | AudioClip,
    ): boolean => {
      if (event.button !== 0 || !event.shiftKey) return false;

      const folder = findTakeFolderForClip(track.takeFolders, clip.id);
      if (!folder?.expanded) return false;

      const clipArea = clipAreaRef.current;
      if (!clipArea) return false;

      event.preventDefault();
      event.stopPropagation();

      const laneLeft = clipArea.getBoundingClientRect().left;
      const beatAtClientX = (clientX: number) =>
        snapBeatForMode(
          pxToBeat(pointerXToContentPx(clientX, laneLeft), pixelsPerBeatRef.current),
          snapModeRef.current,
          beatsPerBarRef.current,
        );

      const startBeat = beatAtClientX(event.clientX);
      let endBeat = startBeat;

      beginWindowPointerSession({
        pointerId: event.pointerId,
        startClient: { clientX: event.clientX, clientY: event.clientY },
        captureTarget: event.currentTarget,
        moveListenerOptions: { passive: false },
        onMoveCoalesced: (client) => {
          endBeat = beatAtClientX(client.clientX);
        },
        onUp: (_client, ctx) => {
          if (!ctx.didExceedThreshold) return;
          const swipeStart = Math.min(startBeat, endBeat);
          const swipeEnd = Math.max(startBeat, endBeat);
          const durationBeats = Math.max(0.001, swipeEnd - swipeStart);
          dispatchRef.current({
            type: "APPLY_TAKE_FOLDER_COMP_SWIPE",
            trackId: track.id,
            folderId: folder.id,
            startBeat: swipeStart,
            durationBeats,
            takeClipId: clip.id,
          });
        },
      });

      return true;
    },
    [beginWindowPointerSession, clipAreaRef],
  );

  return { tryBeginCompSwipe };
}
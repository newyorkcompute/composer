"use client";

import { useCallback, useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject, useLayoutEffect } from "react";
import {
  resizeAudioGenerationRangeEnd,
  resizeAudioGenerationRangeStart,
} from "@/lib/music/audio-generation-range";
import { bindWindowPointerListeners } from "@/lib/editor/window-pointer-session";
import { beatToPx, pointerXToContentPx, pxToBeat } from "@/lib/editor/zoom";
import type { BarRange } from "@composer/song";

type AudioGenerationDraftDragState = {
  pointerId: number;
  handlers: {
    move: (event: PointerEvent) => void;
    up: (event: PointerEvent) => void;
    cancel: (event: PointerEvent) => void;
  };
  unbindWindowListeners: () => void;
};

export type AudioGenerationDraftRangeProps = {
  draftRange: BarRange;
  pixelsPerBeat: number;
  beatsPerBar: number;
  projectLengthBars: number;
  clipAreaRef: RefObject<HTMLDivElement | null>;
  onRangeChange?: (barRange: BarRange) => void;
  onDragComplete?: () => void;
};

export function AudioGenerationDraftRange({
  draftRange,
  pixelsPerBeat,
  beatsPerBar,
  projectLengthBars,
  clipAreaRef,
  onRangeChange,
  onDragComplete,
}: AudioGenerationDraftRangeProps) {
  const dragRef = useRef<AudioGenerationDraftDragState | null>(null);
  const pixelsPerBeatRef = useRef(pixelsPerBeat);
  useLayoutEffect(() => {
    pixelsPerBeatRef.current = pixelsPerBeat;
  });

  const finishDrag = useCallback((pointerId?: number) => {
    const active = dragRef.current;
    if (!active || (pointerId !== undefined && active.pointerId !== pointerId)) {
      return;
    }
    active.unbindWindowListeners();
    dragRef.current = null;
  }, []);

  useEffect(() => () => finishDrag(), [finishDrag]);

  const rangeFromPointer = useCallback(
    (edge: "start" | "end", initialRange: BarRange, clientX: number): BarRange => {
      const area = clipAreaRef.current;
      if (!area) return initialRange;

      const rawBeat = pxToBeat(
        pointerXToContentPx(clientX, area.getBoundingClientRect().left),
        pixelsPerBeatRef.current,
      );
      return edge === "start"
        ? resizeAudioGenerationRangeStart(
            initialRange,
            rawBeat,
            beatsPerBar,
            projectLengthBars,
          )
        : resizeAudioGenerationRangeEnd(
            initialRange,
            rawBeat,
            beatsPerBar,
            projectLengthBars,
          );
    },
    [beatsPerBar, clipAreaRef, projectLengthBars],
  );

  const beginDrag = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>, edge: "start" | "end") => {
      if (event.button !== 0 || !onRangeChange) return;
      const area = clipAreaRef.current;
      if (!area) return;

      event.preventDefault();
      event.stopPropagation();
      finishDrag();
      const pointerId = event.pointerId;
      event.currentTarget.setPointerCapture(pointerId);
      const initialRange = draftRange;

      const handlers = {
        move: (pointerEvent: PointerEvent) => {
          if (pointerEvent.pointerId !== pointerId) return;
          pointerEvent.preventDefault();
          onRangeChange(rangeFromPointer(edge, initialRange, pointerEvent.clientX));
        },
        up: (pointerEvent: PointerEvent) => {
          if (pointerEvent.pointerId !== pointerId) return;
          onRangeChange(rangeFromPointer(edge, initialRange, pointerEvent.clientX));
          onDragComplete?.();
          finishDrag(pointerId);
        },
        cancel: (pointerEvent: PointerEvent) => {
          finishDrag(pointerEvent.pointerId);
        },
      };

      dragRef.current = {
        pointerId,
        handlers,
        unbindWindowListeners: bindWindowPointerListeners(handlers, {
          moveListenerOptions: { passive: false },
        }),
      };
    },
    [clipAreaRef, draftRange, finishDrag, onDragComplete, onRangeChange, rangeFromPointer],
  );

  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLButtonElement>, edge: "start" | "end") => {
      if ((event.key !== "ArrowLeft" && event.key !== "ArrowRight") || !onRangeChange) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const direction = event.key === "ArrowLeft" ? -1 : 1;
      const pointerBar = (edge === "start" ? draftRange.startBar : draftRange.endBar) + direction;
      onRangeChange(
        edge === "start"
          ? resizeAudioGenerationRangeStart(
              draftRange,
              pointerBar * beatsPerBar,
              beatsPerBar,
              projectLengthBars,
            )
          : resizeAudioGenerationRangeEnd(
              draftRange,
              pointerBar * beatsPerBar,
              beatsPerBar,
              projectLengthBars,
            ),
      );
    },
    [beatsPerBar, draftRange, onRangeChange, projectLengthBars],
  );

  return (
    <div
      className="editor-audio-generation-draft"
      style={{
        "--draft-left": `${beatToPx(draftRange.startBar * beatsPerBar, pixelsPerBeat)}px`,
        "--draft-width": `${beatToPx((draftRange.endBar - draftRange.startBar) * beatsPerBar, pixelsPerBeat)}px`,
      }}
      aria-label={`AI audio generation range, bars ${draftRange.startBar + 1} through ${draftRange.endBar}`}
    >
      <span className="editor-audio-generation-draft-label">
        <span aria-hidden>✦</span>
        AI draft · {draftRange.endBar - draftRange.startBar} bars
      </span>
      {/* eslint-disable-next-line no-restricted-syntax -- drag handle */}
      <button
        type="button"
        className="editor-audio-generation-draft-handle is-start"
        aria-label="Resize AI audio range start"
        disabled={!onRangeChange}
        onPointerDown={(event) => beginDrag(event, "start")}
        onKeyDown={(event) => handleKeyDown(event, "start")}
      />
      {/* eslint-disable-next-line no-restricted-syntax -- drag handle */}
      <button
        type="button"
        className="editor-audio-generation-draft-handle is-end"
        aria-label="Resize AI audio range end"
        disabled={!onRangeChange}
        onPointerDown={(event) => beginDrag(event, "end")}
        onKeyDown={(event) => handleKeyDown(event, "end")}
      />
    </div>
  );
}

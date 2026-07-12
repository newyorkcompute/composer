"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  barToPx,
  beatToPx,
  formatSeekAriaValue,
  pointerToSeekBeat,
  stepSeekBeat,
} from "@/lib/editor/zoom";
import { useArrangementZoom } from "@/hooks/useArrangementZoom";
import { useProjectStore } from "@/hooks/useProjectStore";
import { usePlayback } from "@/hooks/usePlayback";
import { barsToBeats } from "@/lib/project";

export function TimelineRuler() {
  const { project } = useProjectStore();
  const { pixelsPerBeat } = useArrangementZoom();
  const { currentBeat, seek } = usePlayback();
  const { beatsPerBar } = project.timeSignature;
  const maxBeat = barsToBeats(project.lengthBars, project.timeSignature);
  const totalWidth = barToPx(project.lengthBars, beatsPerBar, pixelsPerBeat);
  const bars = Array.from({ length: project.lengthBars }, (_, i) => i);

  const rulerRef = useRef<HTMLDivElement>(null);
  const didDragRef = useRef(false);
  const pointerSeekRafRef = useRef<number | null>(null);
  const pendingPointerXRef = useRef<number | null>(null);
  const lastAppliedPointerXRef = useRef<number | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);

  const seekFromPointer = useCallback(
    (clientX: number) => {
      const el = rulerRef.current;
      if (!el) return;
      const beat = pointerToSeekBeat(
        clientX,
        el.getBoundingClientRect().left,
        pixelsPerBeat,
        maxBeat,
      );
      seek(beat);
    },
    [pixelsPerBeat, maxBeat, seek],
  );

  const applyPointerSeek = useCallback(
    (clientX: number) => {
      if (lastAppliedPointerXRef.current === clientX) return;
      lastAppliedPointerXRef.current = clientX;
      seekFromPointer(clientX);
    },
    [seekFromPointer],
  );

  const queuePointerSeek = useCallback(
    (clientX: number) => {
      pendingPointerXRef.current = clientX;
      if (pointerSeekRafRef.current !== null) return;

      pointerSeekRafRef.current = requestAnimationFrame(() => {
        pointerSeekRafRef.current = null;
        const pendingClientX = pendingPointerXRef.current;
        pendingPointerXRef.current = null;
        if (pendingClientX !== null) applyPointerSeek(pendingClientX);
      });
    },
    [applyPointerSeek],
  );

  const flushPointerSeek = useCallback(
    (clientX: number) => {
      if (pointerSeekRafRef.current !== null) {
        cancelAnimationFrame(pointerSeekRafRef.current);
        pointerSeekRafRef.current = null;
      }
      pendingPointerXRef.current = null;
      applyPointerSeek(clientX);
    },
    [applyPointerSeek],
  );

  useEffect(
    () => () => {
      if (pointerSeekRafRef.current !== null) {
        cancelAnimationFrame(pointerSeekRafRef.current);
      }
    },
    [],
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      didDragRef.current = false;
      lastAppliedPointerXRef.current = null;
      setIsScrubbing(true);
      e.currentTarget.setPointerCapture(e.pointerId);
      applyPointerSeek(e.clientX);
    },
    [applyPointerSeek],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      didDragRef.current = true;
      queuePointerSeek(e.clientX);
    },
    [queuePointerSeek],
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      flushPointerSeek(e.clientX);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      setIsScrubbing(false);
    },
    [flushPointerSeek],
  );

  const handleClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (didDragRef.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, []);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      let nextBeat: number | null = null;

      switch (e.key) {
        case "Home":
          nextBeat = 0;
          break;
        case "End":
          nextBeat = maxBeat;
          break;
        case "ArrowLeft":
          nextBeat = stepSeekBeat(
            currentBeat,
            -1,
            beatsPerBar,
            maxBeat,
            e.shiftKey ? "bar" : "beat",
          );
          break;
        case "ArrowRight":
          nextBeat = stepSeekBeat(
            currentBeat,
            1,
            beatsPerBar,
            maxBeat,
            e.shiftKey ? "bar" : "beat",
          );
          break;
        default:
          return;
      }

      e.preventDefault();
      seek(nextBeat);
    },
    [beatsPerBar, currentBeat, maxBeat, seek],
  );

  return (
    <div
      ref={rulerRef}
      className={`editor-ruler editor-ruler-interactive${isScrubbing ? " is-scrubbing" : ""}`}
      style={{ width: totalWidth }}
      role="slider"
      tabIndex={0}
      aria-label="Timeline playhead position"
      aria-valuemin={0}
      aria-valuemax={maxBeat}
      aria-valuenow={currentBeat}
      aria-valuetext={formatSeekAriaValue(currentBeat, beatsPerBar)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
    >
      {bars.map((bar) => (
        <div
          key={bar}
          className="editor-ruler-tick"
          style={{ left: barToPx(bar, beatsPerBar, pixelsPerBeat) }}
          aria-hidden
        >
          <span>{bar + 1}</span>
        </div>
      ))}
      <div
        className="editor-playhead editor-playhead-ruler"
        style={{ left: beatToPx(currentBeat, pixelsPerBeat) }}
        aria-hidden
      >
        <div className="editor-playhead-handle" />
      </div>
    </div>
  );
}

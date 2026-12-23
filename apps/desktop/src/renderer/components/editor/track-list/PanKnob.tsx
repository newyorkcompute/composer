"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { TrackPanControl } from "@/components/ui/editor-chrome";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/** Pointer travel, in pixels, from hard left to hard right. */
const PAN_DRAG_RANGE_PX = 120;
const PAN_KEY_STEP = 0.05;
const PAN_SWEEP_DEGREES = 135;

function clampPan(pan: number): number {
  return Math.round(Math.max(-1, Math.min(1, pan)) * 100) / 100;
}

export function formatPan(pan: number): string {
  const percent = Math.round(Math.abs(pan) * 100);
  if (percent === 0) return "Center";
  return `${percent}% ${pan < 0 ? "left" : "right"}`;
}

function panAfterKey(pan: number, key: string): number | null {
  if (key === "ArrowRight" || key === "ArrowUp") return clampPan(pan + PAN_KEY_STEP);
  if (key === "ArrowLeft" || key === "ArrowDown") return clampPan(pan - PAN_KEY_STEP);
  if (key === "Home") return -1;
  if (key === "End") return 1;
  return null;
}

/** Drag right or up to pan right, double-click to center. */
export function PanKnob({
  label,
  value,
  hint,
  onCommit,
}: {
  label: string;
  value: number;
  /** Replaces the value in the tooltip. */
  hint?: string;
  onCommit: (pan: number) => void;
}) {
  const [draft, setDraft] = useState<number | null>(null);
  const dragStartRef = useRef<{ pan: number; x: number; y: number } | null>(null);
  const pan = draft ?? value;

  const endDrag = () => {
    dragStartRef.current = null;
    setDraft(null);
  };

  const commit = (next: number) => {
    if (next !== value) onCommit(next);
  };

  const handlePointerDown = (event: PointerEvent<HTMLInputElement>) => {
    event.stopPropagation();
    if (event.button !== 0) return;
    dragStartRef.current = { pan: value, x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: PointerEvent<HTMLInputElement>) => {
    const start = dragStartRef.current;
    if (!start) return;
    const travel = event.clientX - start.x - (event.clientY - start.y);
    setDraft(clampPan(start.pan + (travel / PAN_DRAG_RANGE_PX) * 2));
  };

  const handlePointerUp = () => {
    if (dragStartRef.current) commit(pan);
    endDrag();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation();
    if (event.key === "Escape") {
      endDrag();
      return;
    }
    const next = panAfterKey(value, event.key);
    if (next === null) return;
    event.preventDefault();
    commit(next);
  };

  return (
    <TrackPanControl>
      <svg viewBox="0 0 18 18" aria-hidden>
        <circle cx="9" cy="9" r="8" />
        <path d="M9 7V2.5" transform={`rotate(${pan * PAN_SWEEP_DEGREES} 9 9)`} />
      </svg>
      <Tooltip>
        {/* Invisible over the drawing, so assistive technology gets a real slider. */}
        <TooltipTrigger
          render={
            // eslint-disable-next-line no-restricted-syntax -- invisible over the drawn knob
            <input
              type="range"
              min={-1}
              max={1}
              step={0.01}
              value={pan}
              aria-label={label}
              aria-valuetext={formatPan(pan)}
              onChange={(event) => {
                // The browser also moves the range during a drag, which the knob measures itself.
                if (!dragStartRef.current) commit(event.currentTarget.valueAsNumber);
              }}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={endDrag}
              onClick={(event) => event.stopPropagation()}
              onDoubleClick={(event) => {
                event.stopPropagation();
                commit(0);
              }}
              onKeyDown={handleKeyDown}
            />
          }
        />
        <TooltipContent>{hint ?? `Pan: ${formatPan(pan)}`}</TooltipContent>
      </Tooltip>
    </TrackPanControl>
  );
}

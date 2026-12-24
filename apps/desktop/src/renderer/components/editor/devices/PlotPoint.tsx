"use client";

import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { cn } from "@/lib/utils";

const NUDGES: Partial<Record<string, readonly [x: number, y: number]>> = {
  ArrowUp: [0, 1],
  ArrowDown: [0, -1],
  ArrowRight: [1, 0],
  ArrowLeft: [-1, 0],
};

/** A point to drag on a `DevicePlot`. Positions are in percent of the plot, from its top left. */
export function PlotPoint({
  x,
  y,
  label,
  number,
  selected = true,
  disabled,
  onSelect,
  onBegin,
  onDrag,
  onNudge,
  onReset,
  onCommit,
  onCancel,
}: {
  x: number;
  y: number;
  label: string;
  /** Shown on the point, to tell several apart. */
  number?: number;
  selected?: boolean;
  disabled: boolean;
  onSelect?: () => void;
  onBegin: () => void;
  onDrag: (x: number, y: number) => void;
  /** An arrow key: one step right or up is 1, left or down is -1. */
  onNudge: (x: number, y: number) => void;
  onReset: () => void;
  onCommit: () => void;
  onCancel: () => void;
}) {
  /** The pointer's distance from the middle of the point it holds. */
  const gripRef = useRef<{ x: number; y: number } | null>(null);

  const pointerPosition = ({ currentTarget, clientX, clientY }: PointerEvent<HTMLElement>) => {
    const { left, top, width, height } = currentTarget.parentElement!.getBoundingClientRect();
    return { x: ((clientX - left) / width) * 100, y: ((clientY - top) / height) * 100 };
  };

  const endDrag = () => {
    gripRef.current = null;
    onCommit();
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      onCancel();
      return;
    }
    const nudge = NUDGES[event.key];
    if (!nudge) return;
    event.preventDefault();
    event.stopPropagation();
    onNudge(...nudge);
  };

  return (
    // eslint-disable-next-line no-restricted-syntax -- dragged on the plot
    <button
      type="button"
      className={cn("editor-plot-point", selected && "is-selected")}
      style={{ "--plot-x": `${x}%`, "--plot-y": `${y}%` }}
      disabled={disabled}
      aria-label={label}
      title="Drag to shape · double-click to reset · arrow keys to nudge"
      onFocus={onSelect}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        const pointer = pointerPosition(event);
        gripRef.current = { x: pointer.x - x, y: pointer.y - y };
        onSelect?.();
        onBegin();
      }}
      onPointerMove={(event) => {
        const grip = gripRef.current;
        if (!grip) return;
        const pointer = pointerPosition(event);
        onDrag(pointer.x - grip.x, pointer.y - grip.y);
      }}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={onReset}
      onKeyDown={handleKeyDown}
    >
      {number}
    </button>
  );
}

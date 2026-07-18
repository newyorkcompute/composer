"use client";

import { useCallback, useRef, useState } from "react";
import {
  applyHorizontalLeftEdgeDrag,
  applyHorizontalRightEdgeDrag,
  applySeparatorKeyboardResize,
  applyVerticalTopEdgeDrag,
  type ResizeEdge,
  type ResizeOrientation,
} from "@/lib/editor/panel-resize";
import { cn } from "@/lib/utils";

interface PanelResizeSeparatorProps {
  orientation: ResizeOrientation;
  /** Which edge of the panel moves with the separator. Defaults to start (top/left). */
  edge?: ResizeEdge;
  value: number;
  min: number;
  max: number;
  defaultValue: number;
  /** Live preview during pointer drag; omit side effects when only onCommit is provided. */
  onChange: (value: number) => void;
  /** Persist the final value on pointer-up, keyboard, and double-click reset. */
  onCommit?: (value: number) => void;
  className?: string;
  label: string;
  hidden?: boolean;
}

export function PanelResizeSeparator({
  orientation,
  edge = "start",
  value,
  min,
  max,
  defaultValue,
  onChange,
  onCommit,
  className,
  label,
  hidden = false,
}: PanelResizeSeparatorProps) {
  const dragStartRef = useRef<{ value: number; pointer: number } | null>(null);
  const lastDragValueRef = useRef<number | null>(null);
  const [isActive, setIsActive] = useState(false);
  const [dragPreviewValue, setDragPreviewValue] = useState<number | null>(null);

  const commitValue = onCommit ?? onChange;
  const displayValue = dragPreviewValue ?? value;

  const endDrag = useCallback((target: HTMLElement, pointerId: number) => {
    dragStartRef.current = null;
    if (target.hasPointerCapture(pointerId)) {
      target.releasePointerCapture(pointerId);
    }
    setIsActive(false);
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (hidden || e.button !== 0) return;
      dragStartRef.current = {
        value,
        pointer: orientation === "horizontal" ? e.clientY : e.clientX,
      };
      lastDragValueRef.current = null;
      setDragPreviewValue(null);
      setIsActive(true);
      e.currentTarget.setPointerCapture(e.pointerId);
      e.preventDefault();
    },
    [hidden, orientation, value],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const start = dragStartRef.current;
      if (!start || !e.currentTarget.hasPointerCapture(e.pointerId)) return;

      const delta =
        orientation === "horizontal" ? e.clientY - start.pointer : e.clientX - start.pointer;
      const next =
        orientation === "horizontal"
          ? applyVerticalTopEdgeDrag(start.value, delta, min, max)
          : edge === "start"
            ? applyHorizontalLeftEdgeDrag(start.value, delta, min, max)
            : applyHorizontalRightEdgeDrag(start.value, delta, min, max);

      lastDragValueRef.current = next;
      setDragPreviewValue(next);
      onChange(next);
    },
    [edge, max, min, onChange, orientation],
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (dragStartRef.current && lastDragValueRef.current !== null) {
        commitValue(lastDragValueRef.current);
      }
      lastDragValueRef.current = null;
      setDragPreviewValue(null);
      endDrag(e.currentTarget, e.pointerId);
    },
    [commitValue, endDrag],
  );

  const handlePointerCancel = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (dragStartRef.current) {
        onChange(value);
      }
      lastDragValueRef.current = null;
      setDragPreviewValue(null);
      endDrag(e.currentTarget, e.pointerId);
    },
    [endDrag, onChange, value],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const next = applySeparatorKeyboardResize(
        value,
        e.key,
        e.shiftKey,
        orientation,
        min,
        max,
        edge,
      );
      if (next === null) return;
      e.preventDefault();
      commitValue(next);
    },
    [commitValue, edge, max, min, orientation, value],
  );

  const handleDoubleClick = useCallback(() => {
    commitValue(defaultValue);
  }, [commitValue, defaultValue]);

  return (
    <div
      role="separator"
      aria-orientation={orientation}
      aria-valuenow={Math.round(displayValue)}
      aria-valuemin={min}
      aria-valuemax={Math.round(max)}
      aria-label={label}
      aria-hidden={hidden ? true : undefined}
      title={label}
      tabIndex={hidden ? -1 : 0}
      className={cn(
        "editor-resize-handle",
        `editor-resize-handle-${orientation}`,
        isActive && "is-active",
        hidden && "is-hidden",
        className,
      )}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onKeyDown={handleKeyDown}
      onDoubleClick={handleDoubleClick}
    />
  );
}

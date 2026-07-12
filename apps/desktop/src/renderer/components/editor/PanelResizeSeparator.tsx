"use client";

import { useCallback, useRef, useState } from "react";
import {
  applyHorizontalLeftEdgeDrag,
  applySeparatorKeyboardResize,
  applyVerticalTopEdgeDrag,
  type ResizeOrientation,
} from "@/lib/editor/panel-resize";
import { cn } from "@/lib/utils";

interface PanelResizeSeparatorProps {
  orientation: ResizeOrientation;
  value: number;
  min: number;
  max: number;
  defaultValue: number;
  onChange: (value: number) => void;
  className?: string;
  label: string;
  hidden?: boolean;
}

export function PanelResizeSeparator({
  orientation,
  value,
  min,
  max,
  defaultValue,
  onChange,
  className,
  label,
  hidden = false,
}: PanelResizeSeparatorProps) {
  const dragStartRef = useRef<{ value: number; pointer: number } | null>(null);
  const [isActive, setIsActive] = useState(false);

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

      if (orientation === "horizontal") {
        onChange(
          applyVerticalTopEdgeDrag(
            start.value,
            e.clientY - start.pointer,
            min,
            max,
          ),
        );
      } else {
        onChange(
          applyHorizontalLeftEdgeDrag(
            start.value,
            e.clientX - start.pointer,
            min,
            max,
          ),
        );
      }
    },
    [max, min, onChange, orientation],
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      endDrag(e.currentTarget, e.pointerId);
    },
    [endDrag],
  );

  const handlePointerCancel = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      endDrag(e.currentTarget, e.pointerId);
    },
    [endDrag],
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
      );
      if (next === null) return;
      e.preventDefault();
      onChange(next);
    },
    [max, min, onChange, orientation, value],
  );

  const handleDoubleClick = useCallback(() => {
    onChange(defaultValue);
  }, [defaultValue, onChange]);

  return (
    <div
      role="separator"
      aria-orientation={orientation}
      aria-valuenow={Math.round(value)}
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

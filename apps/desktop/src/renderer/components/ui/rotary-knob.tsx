"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "@/lib/utils";

const ARC_START_DEG = 135;
const ARC_SWEEP_DEG = 270;
const DRAG_PIXELS_FOR_FULL_RANGE = 110;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function stepDecimalPlaces(step: number): number {
  if (!Number.isFinite(step) || step <= 0) return 0;
  const text = String(step);
  if (/e-/i.test(text)) {
    return Number(text.split(/e-/i)[1] ?? 0);
  }
  const fraction = text.split(".")[1];
  return fraction?.length ?? 0;
}

function snapToStep(value: number, min: number, max: number, step: number): number {
  if (step <= 0) return clamp(value, min, max);
  const snapped = Math.round((value - min) / step) * step + min;
  const rounded = Number(snapped.toFixed(stepDecimalPlaces(step)));
  return clamp(rounded, min, max);
}

function polarToCartesian(cx: number, cy: number, radius: number, angleDeg: number) {
  const radians = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(radians),
    y: cy + radius * Math.sin(radians),
  };
}

function describeArc(
  cx: number,
  cy: number,
  radius: number,
  startDeg: number,
  endDeg: number,
): string {
  const start = polarToCartesian(cx, cy, radius, endDeg);
  const end = polarToCartesian(cx, cy, radius, startDeg);
  const largeArc = endDeg - startDeg <= 180 ? 0 : 1;
  return `M ${start.x} ${start.y} A ${radius} ${radius} 0 ${largeArc} 0 ${end.x} ${end.y}`;
}

export type RotaryKnobProps = {
  id?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
  bipolar?: boolean;
  "aria-label": string;
  "aria-valuetext"?: string;
  className?: string;
  onValueChange?: (value: number) => void;
  onValueCommit?: (value: number) => void;
  onPointerDragStart?: () => void;
  onPointerDragCancel?: () => void;
  onBlur?: (event: FocusEvent<HTMLDivElement>) => void;
};

/**
 * Ableton-style rotary control: value ring + vertical drag.
 * Commits on pointer release for undo-friendly editing.
 */
export function RotaryKnob({
  id,
  value,
  min,
  max,
  step = 1,
  disabled = false,
  bipolar = min < 0 && max > 0,
  "aria-label": ariaLabel,
  "aria-valuetext": ariaValueText,
  className,
  onValueChange,
  onValueCommit,
  onPointerDragStart,
  onPointerDragCancel,
  onBlur,
}: RotaryKnobProps) {
  const reactId = useId();
  const controlId = id ?? reactId;
  const span = max - min || 1;
  const normalized = clamp((value - min) / span, 0, 1);
  const pointerIdRef = useRef<number | null>(null);
  const dragOriginYRef = useRef(0);
  const dragOriginValueRef = useRef(value);
  const latestValueRef = useRef(value);
  const draggingRef = useRef(false);

  useEffect(() => {
    latestValueRef.current = value;
  }, [value]);

  const applyDelta = useCallback(
    (clientY: number) => {
      const deltaY = dragOriginYRef.current - clientY;
      const next = snapToStep(
        dragOriginValueRef.current + (deltaY / DRAG_PIXELS_FOR_FULL_RANGE) * span,
        min,
        max,
        step,
      );
      latestValueRef.current = next;
      onValueChange?.(next);
    },
    [max, min, onValueChange, span, step],
  );

  const endDrag = useCallback(
    (commit: boolean) => {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      pointerIdRef.current = null;
      if (commit) {
        onValueCommit?.(latestValueRef.current);
      } else {
        onPointerDragCancel?.();
      }
    },
    [onPointerDragCancel, onValueCommit],
  );

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    pointerIdRef.current = event.pointerId;
    draggingRef.current = true;
    dragOriginYRef.current = event.clientY;
    dragOriginValueRef.current = value;
    latestValueRef.current = value;
    onPointerDragStart?.();
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || pointerIdRef.current !== event.pointerId) return;
    applyDelta(event.clientY);
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    endDrag(true);
  };

  const onPointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== event.pointerId) return;
    endDrag(false);
  };

  const nudge = (direction: 1 | -1, large: boolean) => {
    if (disabled) return;
    const amount = step * (large ? 10 : 1) * direction;
    const next = snapToStep(value + amount, min, max, step);
    onValueChange?.(next);
    onValueCommit?.(next);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    event.stopPropagation();
    switch (event.key) {
      case "ArrowUp":
      case "ArrowRight":
        event.preventDefault();
        nudge(1, event.shiftKey);
        break;
      case "ArrowDown":
      case "ArrowLeft":
        event.preventDefault();
        nudge(-1, event.shiftKey);
        break;
      case "Home":
        event.preventDefault();
        onValueChange?.(min);
        onValueCommit?.(min);
        break;
      case "End":
        event.preventDefault();
        onValueChange?.(max);
        onValueCommit?.(max);
        break;
      case "Escape":
        if (draggingRef.current) {
          event.preventDefault();
          endDrag(false);
        }
        break;
      default:
        break;
    }
  };

  const size = 36;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 13;
  const trackEnd = ARC_START_DEG + ARC_SWEEP_DEG;
  const valueAngle = ARC_START_DEG + normalized * ARC_SWEEP_DEG;
  const zeroNormalized = bipolar ? clamp((0 - min) / span, 0, 1) : 0;
  const zeroAngle = ARC_START_DEG + zeroNormalized * ARC_SWEEP_DEG;
  const valuePath = bipolar
    ? describeArc(
        cx,
        cy,
        radius,
        Math.min(zeroAngle, valueAngle),
        Math.max(zeroAngle, valueAngle),
      )
    : describeArc(cx, cy, radius, ARC_START_DEG, valueAngle);
  const indicator = polarToCartesian(cx, cy, radius - 4, valueAngle);

  return (
    <div
      id={controlId}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={ariaValueText}
      aria-disabled={disabled || undefined}
      data-disabled={disabled || undefined}
      data-slot="rotary-knob"
      className={cn("editor-rotary-knob", disabled && "is-disabled", className)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onKeyDown={onKeyDown}
      onBlur={onBlur}
    >
      <svg
        className="editor-rotary-knob-svg"
        viewBox={`0 0 ${size} ${size}`}
        width={size}
        height={size}
        aria-hidden
      >
        <path
          className="editor-rotary-knob-track"
          d={describeArc(cx, cy, radius, ARC_START_DEG, trackEnd)}
          fill="none"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        {normalized > 0.001 || (bipolar && Math.abs(normalized - zeroNormalized) > 0.001) ? (
          <path
            className="editor-rotary-knob-value"
            d={valuePath}
            fill="none"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        ) : null}
        <circle className="editor-rotary-knob-face" cx={cx} cy={cy} r={10.5} />
        <circle
          className="editor-rotary-knob-indicator"
          cx={indicator.x}
          cy={indicator.y}
          r={1.6}
        />
      </svg>
    </div>
  );
}

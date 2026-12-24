"use client";

import { useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { paramRestPosition, paramToPosition, positionToParam, stepParam } from "@/lib/editor/param-scale";
import { formatTrackInsertParamValue } from "@composer/song/track-insert-format";
import type { TrackInsertParamSpec } from "@composer/song/track-inserts";
import { KnobDial } from "./KnobDial";
import { KnobValue } from "./KnobValue";

/** Pointer travel, in pixels, from one end to the other. */
const DRAG_RANGE_PX = 170;
/** Holding Shift slows a drag down this much. */
const FINE_DRAG = 0.25;
const LARGE_STEP = 10;

function pressesOfKey({ key, shiftKey }: KeyboardEvent): number | null {
  const presses = shiftKey ? LARGE_STEP : 1;
  if (key === "ArrowUp" || key === "ArrowRight") return presses;
  if (key === "ArrowDown" || key === "ArrowLeft") return -presses;
  if (key === "PageUp") return LARGE_STEP;
  if (key === "PageDown") return -LARGE_STEP;
  if (key === "Home") return -Infinity;
  if (key === "End") return Infinity;
  return null;
}

/**
 * One setting as a knob. Drag up or right to turn it up, double-click to reset it, or click its
 * value to type one. The dial and how it turns are adapted from audio/ui's Knob, copyright
 * © 2025 Ouest Labs, MIT License (https://github.com/ouestlabs/audio-ui).
 */
export function DeviceKnob({
  spec,
  name = spec.label,
  value,
  disabled,
  action,
  onBegin,
  onPreview,
  onCommit,
  onCancel,
}: {
  spec: Omit<TrackInsertParamSpec, "name">;
  /** A shorter name to show, where the full one is clear from its surroundings. */
  name?: string;
  value: number;
  disabled: boolean;
  /** A button beside the knob. */
  action?: ReactNode;
  onBegin: () => void;
  onPreview: (value: number) => void;
  /** Gets the last value that was previewed. */
  onCommit: (value: number) => void;
  onCancel: () => void;
}) {
  /** The position is kept apart from the value, which moves in whole steps. */
  const dragRef = useRef<{ position: number; value: number; x: number; y: number } | null>(null);
  const position = paramToPosition(spec, value);
  const text = formatTrackInsertParamValue(spec, value);

  const change = (next: number) => {
    onBegin();
    onPreview(next);
    onCommit(next);
  };

  const handlePointerDown = (event: PointerEvent<HTMLInputElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { position, value, x: event.clientX, y: event.clientY };
    onBegin();
  };

  const handlePointerMove = ({ clientX, clientY, shiftKey }: PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const travel = clientX - drag.x - (clientY - drag.y);
    const turn = (travel / DRAG_RANGE_PX) * (shiftKey ? FINE_DRAG : 1);
    const turned = Math.min(1, Math.max(0, drag.position + turn));
    const next = positionToParam(spec, turned);
    dragRef.current = { position: turned, value: next, x: clientX, y: clientY };
    if (next !== drag.value) onPreview(next);
  };

  const endDrag = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag) onCommit(drag.value);
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === "Escape" && dragRef.current) {
      event.preventDefault();
      dragRef.current = null;
      onCancel();
      return;
    }
    const presses = pressesOfKey(event);
    if (presses === null) return;
    event.preventDefault();
    change(stepParam(spec, value, presses));
  };

  return (
    <div className="editor-device-param">
      <span className="editor-device-param-name" aria-hidden>
        {name}
      </span>
      <div className="editor-device-knob">
        <KnobDial position={position} restPosition={paramRestPosition(spec)} />
        {/* Invisible over the drawing, so assistive technology gets a real slider. */}
        {/* eslint-disable-next-line no-restricted-syntax -- invisible over the drawn knob */}
        <input
          type="range"
          min={0}
          max={1}
          step="any"
          value={position}
          disabled={disabled}
          aria-label={spec.label}
          aria-valuetext={text}
          title="Drag up or down · Shift for fine moves · double-click to reset"
          onChange={(event) => {
            // The browser also moves the range during a drag, which the knob measures itself.
            if (!dragRef.current) change(positionToParam(spec, event.currentTarget.valueAsNumber));
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onDoubleClick={() => change(spec.default)}
          onKeyDown={handleKeyDown}
        />
      </div>
      {action}
      <KnobValue spec={spec} value={value} text={text} disabled={disabled} onChange={change} />
    </div>
  );
}

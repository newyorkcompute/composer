"use client";

import { useCallback, type ReactNode } from "react";
import {
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
} from "@ui-sdk/react/slider";

const heightOf = (db: number, min: number, max: number) => `${((db - min) / (max - min)) * 100}%`;

/** The marks of a `Fader` with the same range and height. */
export function FaderScale({
  marks,
  min,
  max,
}: {
  marks: readonly number[];
  min: number;
  max: number;
}) {
  return (
    <div className="editor-output-scale" aria-hidden>
      {marks.map((mark) => (
        <span key={mark} style={{ "--mark-y": heightOf(mark, min, max) }}>
          {Math.abs(mark)}
        </span>
      ))}
    </div>
  );
}

/** A volume fader in dB, with room for a `LevelMeter` and marks beside it. Double-click to reset it. */
export function Fader({
  label,
  value,
  text,
  min,
  max,
  step,
  marks,
  meter,
  disabled = false,
  onPreview,
  onCommit,
  onReset,
  onCancel,
}: {
  label: string;
  /** In dB, like `min`, `max` and `step`. */
  value: number;
  /** The value the way people read it, for screen readers. */
  text: string;
  min: number;
  /** 0 or more. */
  max: number;
  step: number;
  /** Left out where several faders share one scale. */
  marks?: readonly number[];
  /** Its top lines up with 0 dB. */
  meter?: ReactNode;
  disabled?: boolean;
  onPreview: (value: number) => void;
  onCommit: (value: number) => void;
  onReset: () => void;
  onCancel: () => void;
}) {
  const format = useCallback(() => text, [text]);
  return (
    <div className="editor-output" style={{ "--meter-height": heightOf(0, min, max) }}>
      <Slider
        className="editor-output-slider"
        orientation="vertical"
        min={min}
        max={max}
        step={step}
        value={[Math.min(max, Math.max(min, value))]}
        disabled={disabled}
        format={format}
        onValueChange={([next]) => onPreview(next!)}
        onValueCommit={([next]) => onCommit(next!)}
        onDoubleClick={onReset}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key !== "Escape") return;
          event.preventDefault();
          onCancel();
        }}
        onBlur={onCancel}
        title="Drag to set the volume · double-click for 0 dB"
      >
        <SliderControl>
          <SliderTrack>
            <SliderIndicator />
            <SliderThumb index={0} aria-label={label} />
          </SliderTrack>
        </SliderControl>
      </Slider>
      {meter}
      {marks ? <FaderScale marks={marks} min={min} max={max} /> : null}
    </div>
  );
}

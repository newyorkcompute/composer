"use client";

import { useId, type ReactNode } from "react";
import { Slider } from "@/components/ui/slider";

export function DeviceParamSlider({
  label,
  text,
  value,
  min,
  max,
  step,
  disabled,
  action,
  onBegin,
  onPreview,
  onCommit,
  onCancel,
}: {
  label: string;
  /** The value as people read it, with its unit. */
  text: string;
  value: number;
  min: number;
  max: number;
  step: number;
  disabled: boolean;
  /** A button beside the name. */
  action?: ReactNode;
  onBegin: () => void;
  onPreview: (value: number) => void;
  onCommit: () => void;
  onCancel: () => void;
}) {
  const labelId = useId();
  return (
    <div className="editor-device-param">
      <div className="editor-device-param-header">
        <span id={labelId}>{label}</span>
        {action}
        <span className="editor-device-value" aria-hidden>
          {text}
        </span>
      </div>
      <Slider
        value={[value]}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onPointerDown={onBegin}
        onValueChange={([next]) => onPreview(next)}
        onValueCommit={onCommit}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key !== "Escape") return;
          event.preventDefault();
          onCancel();
        }}
        aria-labelledby={labelId}
        aria-valuetext={text}
      />
    </div>
  );
}

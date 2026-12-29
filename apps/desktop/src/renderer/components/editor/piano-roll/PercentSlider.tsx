"use client";

import { Slider } from "@composer/ui/components/slider";

export function PercentSlider({
  label,
  name,
  value,
  disabled,
  onChange,
}: {
  label: string;
  /** What a screen reader calls it. */
  name: string;
  value: number;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  const percent = Math.round(value * 100);
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="w-14 shrink-0 text-muted-foreground">{label}</span>
      <Slider
        className="flex-1"
        min={0}
        max={100}
        step={1}
        value={percent}
        disabled={disabled}
        onValueChange={(next) => onChange(next / 100)}
        aria-label={name}
        aria-valuetext={`${percent}%`}
      />
      <span className="w-9 shrink-0 text-right font-mono tabular-nums">{percent}%</span>
    </div>
  );
}

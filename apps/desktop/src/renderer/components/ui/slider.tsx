"use client";

import * as React from "react";
import {
  Slider as UiSlider,
  SliderControl as UiSliderControl,
  SliderIndicator as UiSliderIndicator,
  SliderThumb as UiSliderThumb,
  SliderTrack as UiSliderTrack,
} from "@ui-sdk/react/slider";

import { mergePartClassName } from "@/components/ui/merge-part-class-name";

const SLIDER_EDITOR_CLASS = {
  master: "editor-master-volume-slider",
  zoom: "editor-zoom-slider",
  pan: "editor-track-pan-slider",
  volume: "editor-track-volume-slider",
  insert: "editor-track-insert-param-slider",
} as const;

type SliderProps<Value extends number | number[] = number[]> =
  React.ComponentProps<typeof UiSlider<Value>> & {
    "aria-valuetext"?: string;
    editor?: keyof typeof SLIDER_EDITOR_CLASS;
  };

function Slider<Value extends number | number[] = number[]>({
  className,
  editor,
  defaultValue,
  value,
  min = 0,
  max = 100,
  format,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  "aria-describedby": ariaDescribedBy,
  "aria-valuetext": ariaValueText,
  ...props
}: SliderProps<Value>) {
  const thumbCount = Array.isArray(value)
    ? value.length
    : Array.isArray(defaultValue)
      ? defaultValue.length
      : 1;

  const resolvedFormat = React.useMemo(
    () =>
      format ??
      (ariaValueText !== undefined ? () => ariaValueText : undefined),
    [format, ariaValueText],
  );

  return (
    <UiSlider<Value>
      defaultValue={defaultValue}
      value={value}
      min={min}
      max={max}
      format={resolvedFormat}
      className={mergePartClassName(
        `relative flex w-full touch-none items-center select-none data-disabled:opacity-50 data-vertical:h-full data-vertical:min-h-40 data-vertical:w-auto data-vertical:flex-col${editor ? ` ${SLIDER_EDITOR_CLASS[editor]}` : ""}`,
        className,
      )}
      {...props}
    >
      <UiSliderControl className="relative flex w-full touch-none items-center data-horizontal:h-full data-horizontal:min-h-3 data-vertical:h-full data-vertical:w-full data-vertical:min-w-3 data-vertical:justify-center">
        <UiSliderTrack className="relative grow rounded-full bg-muted data-horizontal:h-1 data-horizontal:w-full data-vertical:h-full data-vertical:w-1">
          <UiSliderIndicator className="rounded-full bg-primary select-none data-horizontal:h-full data-vertical:w-full" />
          {Array.from({ length: thumbCount }, (_, index) => (
            <UiSliderThumb
              key={index}
              index={index}
              aria-label={ariaLabel}
              aria-labelledby={ariaLabelledBy}
              aria-describedby={ariaDescribedBy}
              className="block size-3 shrink-0 rounded-full border border-ring bg-white ring-ring/50 transition-[color,box-shadow] select-none after:absolute after:-inset-2 hover:ring-3 has-[:focus-visible]:ring-3 active:ring-3 data-dragging:ring-3 data-disabled:pointer-events-none data-disabled:opacity-50"
            />
          ))}
        </UiSliderTrack>
      </UiSliderControl>
    </UiSlider>
  );
}

export { Slider };

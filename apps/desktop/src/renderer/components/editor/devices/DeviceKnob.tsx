"use client";

import type { ComponentProps } from "react";
import {
  formatTrackInsertParamValue,
  parseTrackInsertParamValue,
} from "@composer/song/track-insert-format";
import type { TrackInsertParamSpec } from "@composer/song/track-inserts";
import { Knob } from "@composer/ui";

/** One setting of a device as a knob. */
export function DeviceKnob({
  spec,
  ...props
}: Omit<ComponentProps<typeof Knob>, "label" | "scale" | "format" | "parse"> & {
  spec: Omit<TrackInsertParamSpec, "name">;
}) {
  return (
    <Knob
      label={spec.label}
      scale={spec}
      format={(value) => formatTrackInsertParamValue(spec, value)}
      parse={(text, value) => parseTrackInsertParamValue(spec, text, value)}
      {...props}
    />
  );
}

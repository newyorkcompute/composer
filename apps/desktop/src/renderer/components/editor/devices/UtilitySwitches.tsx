"use client";

import { useId } from "react";
import { Switch } from "@composer/ui/components/switch";
import { TRACK_INSERT_PARAM_SPECS } from "@composer/song/track-inserts";
import type { DevicePlotProps } from "./device-plot-props";

const SWITCHES = TRACK_INSERT_PARAM_SPECS.utility.filter((spec) => spec.unit === "switch");

const HINTS: Record<(typeof SWITCHES)[number]["name"], string> = {
  mono: "Plays the same on both sides",
  flipLeft: "Turns the left side upside down, for two recordings that sound thin together",
  flipRight: "Turns the right side upside down, for two recordings that sound thin together",
};

/** The utility's settings that are only on or off. */
export function UtilitySwitches({
  insert,
  disabled,
  onCommit,
}: Pick<DevicePlotProps<"utility">, "insert" | "disabled" | "onCommit">) {
  const id = useId();
  return (
    <div className="flex min-h-0 flex-1 flex-col justify-evenly gap-1 overflow-y-auto px-1 text-xs">
      {SWITCHES.map(({ name, label }) => (
        <div key={name} className="flex items-center justify-between gap-2" title={HINTS[name]}>
          <span id={`${id}-${name}`}>{label}</span>
          <Switch
            checked={insert[name] === 1}
            disabled={disabled}
            aria-labelledby={`${id}-${name}`}
            onCheckedChange={(isOn) => onCommit({ [name]: isOn ? 1 : 0 })}
          />
        </div>
      ))}
    </div>
  );
}

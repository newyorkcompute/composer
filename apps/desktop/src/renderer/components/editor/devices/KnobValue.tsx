"use client";

import { useState } from "react";
import { EditorButton } from "@/components/ui/editor-chrome";
import { Input } from "@/components/ui/input";
import { parseTrackInsertParamValue } from "@composer/song/track-insert-format";
import type { TrackInsertParamSpec } from "@composer/song/track-inserts";

/** The value under a knob. Click it to type another. */
export function KnobValue({
  spec,
  value,
  text,
  disabled,
  onChange,
}: {
  spec: Omit<TrackInsertParamSpec, "name">;
  value: number;
  text: string;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);

  if (typed === null) {
    return (
      <EditorButton
        editor="device-value"
        disabled={disabled}
        aria-label={`${text}, type ${spec.label}`}
        title="Type a value"
        onClick={() => setTyped(text)}
      >
        {text}
      </EditorButton>
    );
  }

  const finish = () => {
    setTyped(null);
    // Unchanged text is rounded, so reading it back could nudge the value.
    const next = typed === text ? null : parseTrackInsertParamValue(spec, typed, value);
    if (next !== null) onChange(next);
  };
  return (
    <Input
      editor="device-value"
      autoFocus
      value={typed}
      aria-label={spec.label}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setTyped(event.currentTarget.value)}
      onBlur={finish}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") finish();
        if (event.key === "Escape") setTyped(null);
      }}
    />
  );
}

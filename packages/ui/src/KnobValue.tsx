"use client";

import { useState } from "react";
import { Button } from "@ui-sdk/react/button";

/** The value under a knob. Click it to type another. */
export function KnobValue({
  label,
  text,
  disabled,
  parse,
  onChange,
}: {
  label: string;
  text: string;
  disabled: boolean;
  parse: (text: string) => number | null;
  onChange: (value: number) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);

  if (typed === null) {
    return (
      <Button
        className="editor-device-value"
        disabled={disabled}
        aria-label={`${text}, type ${label}`}
        title="Type a value"
        onClick={() => setTyped(text)}
      >
        {text}
      </Button>
    );
  }

  const finish = () => {
    setTyped(null);
    // Unchanged text is rounded, so reading it back could nudge the value.
    const next = typed === text ? null : parse(typed);
    if (next !== null) onChange(next);
  };
  return (
    <input
      className="editor-device-value-input"
      // react-doctor-disable-next-line react-doctor/no-autofocus -- opens when someone clicks the value to type
      autoFocus
      value={typed}
      aria-label={label}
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

import { useEffect, useState } from "react";
import { midiKeyboards } from "@/lib/midi/midi-keyboards";

/** Keys down on any keyboard, so playing a MIDI keyboard lights them up too. */
export function usePressedPitches(): ReadonlySet<number> {
  const [pressed, setPressed] = useState<ReadonlySet<number>>(new Set());
  useEffect(
    () =>
      midiKeyboards.subscribe(({ type, pitch }) =>
        setPressed((current) => {
          const next = new Set(current);
          if (type === "down") next.add(pitch);
          else next.delete(pitch);
          return next;
        }),
      ),
    [],
  );
  return pressed;
}

"use client";

import { forwardRef } from "react";
import {
  PIANO_KEYBOARD_WIDTH,
  cNoteLabel,
  isBlackKey,
  isCNote,
  pitchToY,
} from "@/lib/editor/piano-roll";
import { cn } from "@/lib/utils";

export type PianoRollKeyboardProps = {
  rollHeight: number;
  rowHeight: number;
  visiblePitches: readonly number[];
};

export const PianoRollKeyboard = forwardRef<HTMLDivElement, PianoRollKeyboardProps>(
  function PianoRollKeyboard({ rollHeight, rowHeight, visiblePitches }, ref) {
    return (
      <div
        ref={ref}
        className="editor-piano-keyboard-scroll"
        style={{ width: PIANO_KEYBOARD_WIDTH }}
        aria-hidden
      >
        <div className="editor-piano-keyboard" style={{ height: rollHeight }}>
          {visiblePitches.map((pitch) => {
            const black = isBlackKey(pitch);
            const label = cNoteLabel(pitch);
            return (
              <div
                key={pitch}
                className={cn(
                  "editor-piano-key",
                  black ? "is-black" : "is-white",
                  isCNote(pitch) && "is-c-note",
                )}
                style={{
                  top: pitchToY(pitch, rowHeight),
                  height: rowHeight,
                }}
              >
                {label && <span className="editor-piano-key-label">{label}</span>}
              </div>
            );
          })}
        </div>
      </div>
    );
  },
);

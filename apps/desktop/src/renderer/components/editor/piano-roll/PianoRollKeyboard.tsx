"use client";

import { forwardRef } from "react";
import {
  PIANO_KEYBOARD_WIDTH,
  cNoteLabel,
  pitchToY,
} from "@/lib/editor/piano-roll";
import type { NoteName, ScaleName } from "@/lib/project";
import { cn } from "@/lib/utils";
import { pianoRollRowClassName } from "./piano-roll-ui";

export type PianoRollKeyboardProps = {
  rollHeight: number;
  rowHeight: number;
  visiblePitches: readonly number[];
  projectKey: NoteName;
  scale: ScaleName;
};

export const PianoRollKeyboard = forwardRef<HTMLDivElement, PianoRollKeyboardProps>(
  function PianoRollKeyboard(
    { rollHeight, rowHeight, visiblePitches, projectKey, scale },
    ref,
  ) {
    return (
      <div
        ref={ref}
        className="editor-piano-keyboard-scroll"
        style={{ width: PIANO_KEYBOARD_WIDTH }}
        aria-hidden
      >
        <div className="editor-piano-keyboard" style={{ height: rollHeight }}>
          {visiblePitches.map((pitch) => {
            const label = cNoteLabel(pitch);
            return (
              <div
                key={pitch}
                className={cn(
                  "editor-piano-key",
                  pianoRollRowClassName(pitch, projectKey, scale),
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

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
        style={{ "--keyboard-width": `${PIANO_KEYBOARD_WIDTH}px` }}
        aria-hidden
      >
        <div
          className="editor-piano-keyboard"
          style={{ "--keyboard-height": `${rollHeight}px` }}
        >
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
                  "--key-top": `${pitchToY(pitch, rowHeight)}px`,
                  "--key-height": `${rowHeight}px`,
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

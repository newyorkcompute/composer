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
  auditionEnabled?: boolean;
  pressedPitch?: number | null;
  onKeyPointerDown?: (pitch: number, event: React.PointerEvent<HTMLDivElement>) => void;
  onKeyPointerUp?: (pitch: number, event: React.PointerEvent<HTMLDivElement>) => void;
  onKeyPointerCancel?: (pitch: number) => void;
};

export const PianoRollKeyboard = forwardRef<HTMLDivElement, PianoRollKeyboardProps>(
  function PianoRollKeyboard(
    {
      rollHeight,
      rowHeight,
      visiblePitches,
      projectKey,
      scale,
      auditionEnabled = false,
      pressedPitch = null,
      onKeyPointerDown,
      onKeyPointerUp,
      onKeyPointerCancel,
    },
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
                  auditionEnabled && "can-audition",
                  pressedPitch === pitch && "is-pressed",
                )}
                style={{
                  "--key-top": `${pitchToY(pitch, rowHeight)}px`,
                  "--key-height": `${rowHeight}px`,
                }}
                onPointerDown={
                  auditionEnabled
                    ? (event) => onKeyPointerDown?.(pitch, event)
                    : undefined
                }
                onPointerUp={
                  auditionEnabled
                    ? (event) => onKeyPointerUp?.(pitch, event)
                    : undefined
                }
                onPointerCancel={
                  auditionEnabled ? () => onKeyPointerCancel?.(pitch) : undefined
                }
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

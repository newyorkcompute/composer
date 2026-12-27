"use client";

import type { RefObject } from "react";
import { PIANO_KEYBOARD_WIDTH } from "@/lib/editor/piano-roll";
import type { PianoRollRulerTick } from "@/lib/editor/piano-roll";
import { beatToPx, previewScaledCssPx } from "@/lib/editor/zoom";
import { cn } from "@composer/ui/lib/utils";

export type PianoRollRulerProps = {
  /** The grid scrolls and zooms this through it, so the two move in the same frame. */
  rulerRef: RefObject<HTMLDivElement | null>;
  contentWidth: number;
  beatGridBackgroundImage: string;
  hasSelectedClip: boolean;
  rulerTicks: readonly PianoRollRulerTick[];
  pixelsPerBeat: number;
};

export function PianoRollRuler({
  rulerRef,
  contentWidth,
  beatGridBackgroundImage,
  hasSelectedClip,
  rulerTicks,
  pixelsPerBeat,
}: PianoRollRulerProps) {
  return (
    <>
      <div
        className="editor-piano-roll-ruler-gutter"
        style={{ "--keyboard-width": `${PIANO_KEYBOARD_WIDTH}px` }}
        aria-hidden
      />

      <div className="editor-piano-roll-ruler-scroll" aria-hidden>
        <div
          ref={rulerRef}
          className={cn(
            "editor-piano-roll-ruler",
            !hasSelectedClip && "is-empty",
          )}
          style={{
            "--ruler-width": previewScaledCssPx(contentWidth),
            "--ruler-grid": beatGridBackgroundImage,
          }}
        >
          {hasSelectedClip &&
            rulerTicks.map((tick) => (
              <div
                key={tick.barNumber}
                className="editor-piano-roll-ruler-tick"
                style={{
                  "--ruler-tick-left": previewScaledCssPx(
                    beatToPx(tick.localBeat, pixelsPerBeat),
                  ),
                }}
              >
                <span>{tick.barNumber}</span>
              </div>
            ))}
        </div>
      </div>
    </>
  );
}

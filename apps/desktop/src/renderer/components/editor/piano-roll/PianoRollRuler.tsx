"use client";

import { PIANO_KEYBOARD_WIDTH } from "@/lib/editor/piano-roll";
import type { PianoRollRulerTick } from "@/lib/editor/piano-roll";
import { beatToPx } from "@/lib/editor/zoom";
import { cn } from "@/lib/utils";

export type PianoRollRulerProps = {
  contentWidth: number;
  scrollLeft: number;
  beatGridBackgroundImage: string;
  hasSelectedClip: boolean;
  rulerTicks: readonly PianoRollRulerTick[];
  pixelsPerBeat: number;
};

export function PianoRollRuler({
  contentWidth,
  scrollLeft,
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
          className={cn(
            "editor-piano-roll-ruler",
            !hasSelectedClip && "is-empty",
          )}
          style={{
            "--ruler-width": `${contentWidth}px`,
            "--ruler-shift": `translateX(${-scrollLeft}px)`,
            "--ruler-grid": beatGridBackgroundImage,
          }}
        >
          {hasSelectedClip &&
            rulerTicks.map((tick) => (
              <div
                key={tick.barNumber}
                className="editor-piano-roll-ruler-tick"
                style={{
                  "--ruler-tick-left": `${beatToPx(tick.localBeat, pixelsPerBeat)}px`,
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

"use client";

import type { PointerEvent as ReactPointerEvent } from "react";
import {
  VELOCITY_LANE_HEIGHT,
  velocityToBarHeight,
} from "@/lib/editor/piano-roll-velocity-lane";
import { beatToPx } from "@/lib/editor/zoom";
import type { MidiNote } from "@/lib/project";
import { cn } from "@/lib/utils";

export type PianoRollVelocityLaneProps = {
  notes: readonly MidiNote[];
  selectedNoteIdSet: ReadonlySet<string>;
  clipStartBeat: number;
  pixelsPerBeat: number;
  contentWidth: number;
  scrollLeft: number;
  beatGridImage: string;
  isNotesEditable: boolean;
  /** Left out when the clip is a preview, whose notes can't be selected. */
  onPointerDown?: (event: ReactPointerEvent<HTMLDivElement>) => void;
};

/**
 * One bar per note, as tall as the note is loud. It is pointer-only: each note says its
 * velocity, and the header's slider changes it from the keyboard.
 */
export function PianoRollVelocityLane({
  notes,
  selectedNoteIdSet,
  clipStartBeat,
  pixelsPerBeat,
  contentWidth,
  scrollLeft,
  beatGridImage,
  isNotesEditable,
  onPointerDown,
}: PianoRollVelocityLaneProps) {
  return (
    <>
      <div className="editor-velocity-lane-label" aria-hidden>
        Vel
      </div>
      <div
        className="editor-velocity-lane-scroll"
        style={{ "--velocity-lane-height": `${VELOCITY_LANE_HEIGHT}px` }}
        aria-hidden
      >
        <div
          className={cn("editor-velocity-lane", !isNotesEditable && "is-read-only")}
          style={{
            "--lane-width": `${contentWidth}px`,
            "--lane-shift": `translateX(${-scrollLeft}px)`,
            "--beat-grid-image": beatGridImage,
          }}
          onPointerDown={onPointerDown}
        >
          {notes.map((note) => (
            <div
              key={note.id}
              className={cn(
                "editor-velocity-bar",
                selectedNoteIdSet.has(note.id) && "is-selected",
              )}
              style={{
                "--bar-left": `${beatToPx(note.startBeat - clipStartBeat, pixelsPerBeat)}px`,
                "--bar-height": `${velocityToBarHeight(note.velocity)}px`,
              }}
            />
          ))}
        </div>
      </div>
    </>
  );
}

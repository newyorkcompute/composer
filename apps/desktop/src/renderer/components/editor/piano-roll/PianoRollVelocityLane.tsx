"use client";

import type { PointerEvent as ReactPointerEvent, RefObject } from "react";
import {
  VELOCITY_LANE_HEIGHT,
  velocityToBarHeight,
} from "@/lib/editor/piano-roll-velocity-lane";
import { beatToPx, previewScaledCssPx } from "@/lib/editor/zoom";
import type { MidiNote } from "@composer/song";
import { cn } from "@composer/ui/lib/utils";

export type PianoRollVelocityLaneProps = {
  /** The grid scrolls and zooms this through it, so the two move in the same frame. */
  laneRef: RefObject<HTMLDivElement | null>;
  notes: readonly MidiNote[];
  selectedNoteIdSet: ReadonlySet<string>;
  clipStartBeat: number;
  pixelsPerBeat: number;
  contentWidth: number;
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
  laneRef,
  notes,
  selectedNoteIdSet,
  clipStartBeat,
  pixelsPerBeat,
  contentWidth,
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
          ref={laneRef}
          className={cn("editor-velocity-lane", !isNotesEditable && "is-read-only")}
          style={{
            "--lane-width": previewScaledCssPx(contentWidth),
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
                "--bar-left": previewScaledCssPx(
                  beatToPx(note.startBeat - clipStartBeat, pixelsPerBeat),
                ),
                "--bar-height": `${velocityToBarHeight(note.velocity)}px`,
              }}
            />
          ))}
        </div>
      </div>
    </>
  );
}

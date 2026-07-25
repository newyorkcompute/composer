"use client";

import {
  memo,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { midiPitchLabel, pitchToY } from "@/lib/editor/piano-roll";
import { hitTestNoteEdge } from "@/lib/editor/piano-roll-note-edit";
import { beatToPx } from "@/lib/editor/zoom";
import type { MidiNote } from "@/lib/project";
import { cn } from "@/lib/utils";

export type PianoRollNoteProps = {
  note: MidiNote;
  clipStartBeat: number;
  pixelsPerBeat: number;
  rowHeight: number;
  noteHeight: number;
  isSelected: boolean;
  isDragging: boolean;
  isNotesEditable: boolean;
  isPreviewClip: boolean;
  isLockedClip: boolean;
  isDisabled: boolean;
  getIsNoteDragActive: () => boolean;
  onNoteElement?: (noteId: string, element: HTMLElement | null) => void;
  onNotePointerDown?: (
    event: ReactPointerEvent<HTMLButtonElement>,
    noteId: string,
  ) => void;
  onNoteClick?: () => void;
};

export const PianoRollNote = memo(function PianoRollNote({
  note,
  clipStartBeat,
  pixelsPerBeat,
  rowHeight,
  noteHeight,
  isSelected,
  isDragging,
  isNotesEditable,
  isPreviewClip,
  isLockedClip,
  isDisabled,
  getIsNoteDragActive,
  onNoteElement,
  onNotePointerDown,
  onNoteClick,
}: PianoRollNoteProps) {
  const relBeat = note.startBeat - clipStartBeat;
  const noteWidth = Math.max(beatToPx(note.durationBeats, pixelsPerBeat), 6);
  const noteLabel = midiPitchLabel(note.pitch);
  const showNoteLabel = noteWidth >= 20 && noteHeight >= 10;

  return (
    <button
      type="button"
      ref={(element) => onNoteElement?.(note.id, element)}
      className={cn(
        "editor-note",
        isSelected && "is-selected",
        isDragging && "is-dragging",
      )}
      style={{
        left: beatToPx(relBeat, pixelsPerBeat),
        width: noteWidth,
        top: pitchToY(note.pitch, rowHeight) + 1,
        height: noteHeight,
        "--note-velocity-mix": `${Math.max(
          35,
          Math.round((note.velocity / 127) * 100),
        )}%`,
      } as CSSProperties}
      onPointerDown={
        isPreviewClip
          ? undefined
          : (event) => onNotePointerDown?.(event, note.id)
      }
      onPointerMove={
        isPreviewClip || isLockedClip
          ? undefined
          : (event) => {
              if (getIsNoteDragActive()) return;
              const rect = event.currentTarget.getBoundingClientRect();
              const mode = hitTestNoteEdge(
                event.clientX - rect.left,
                rect.width,
              );
              event.currentTarget.dataset.dragMode = mode;
            }
      }
      onPointerLeave={
        isPreviewClip || isLockedClip
          ? undefined
          : (event) => {
              delete event.currentTarget.dataset.dragMode;
            }
      }
      onClick={(event) => {
        event.stopPropagation();
        onNoteClick?.();
      }}
      aria-pressed={isSelected}
      aria-label={`Note ${noteLabel}, beat ${relBeat.toFixed(2)}, duration ${note.durationBeats} beats`}
      tabIndex={isDisabled || isPreviewClip ? -1 : isSelected ? 0 : -1}
    >
      {isSelected && isNotesEditable && (
        <>
          <span className="editor-note-grip is-start" aria-hidden />
          <span className="editor-note-grip is-end" aria-hidden />
        </>
      )}
      {showNoteLabel && (
        <span className="editor-note-label" aria-hidden>
          {noteLabel}
        </span>
      )}
    </button>
  );
});

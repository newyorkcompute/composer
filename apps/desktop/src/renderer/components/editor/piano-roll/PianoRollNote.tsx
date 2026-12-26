"use client";

import {
  memo,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { midiPitchLabel, pitchToY } from "@/lib/editor/piano-roll";
import { hitTestNoteEdge } from "@/lib/editor/piano-roll-note-edit";
import { beatToPx } from "@/lib/editor/zoom";
import type { MidiNote } from "@composer/song";
import { cn } from "@composer/ui/lib/utils";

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
  onNoteElement?: (element: HTMLElement | null) => void;
  onNotePointerDown?: (
    event: ReactPointerEvent<HTMLButtonElement>,
    noteId: string,
  ) => void;
  onNoteClick?: (note: MidiNote) => void;
};

function pianoRollNotePropsAreEqual(
  prev: PianoRollNoteProps,
  next: PianoRollNoteProps,
): boolean {
  const prevNote = prev.note;
  const nextNote = next.note;
  return (
    prevNote.id === nextNote.id &&
    prevNote.startBeat === nextNote.startBeat &&
    prevNote.durationBeats === nextNote.durationBeats &&
    prevNote.pitch === nextNote.pitch &&
    prevNote.velocity === nextNote.velocity &&
    prev.clipStartBeat === next.clipStartBeat &&
    prev.pixelsPerBeat === next.pixelsPerBeat &&
    prev.rowHeight === next.rowHeight &&
    prev.noteHeight === next.noteHeight &&
    prev.isSelected === next.isSelected &&
    prev.isDragging === next.isDragging &&
    prev.isNotesEditable === next.isNotesEditable &&
    prev.isPreviewClip === next.isPreviewClip &&
    prev.isLockedClip === next.isLockedClip &&
    prev.isDisabled === next.isDisabled
  );
}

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
  const showNoteLabel = noteWidth >= 20 && noteHeight >= 11;

  return (
    // eslint-disable-next-line no-restricted-syntax -- dragged and resized on the piano roll
    <button
      type="button"
      ref={onNoteElement}
      className={cn(
        "editor-note",
        isSelected && "is-selected",
        isDragging && "is-dragging",
      )}
      style={{
        "--note-left": `${beatToPx(relBeat, pixelsPerBeat)}px`,
        "--note-width": `${noteWidth}px`,
        "--note-top": `${pitchToY(note.pitch, rowHeight) + 1}px`,
        "--note-height": `${noteHeight}px`,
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
        onNoteClick?.(note);
      }}
      aria-pressed={isSelected}
      aria-label={`Note ${noteLabel}, beat ${relBeat.toFixed(2)}, duration ${Number(note.durationBeats.toFixed(2))} beats, velocity ${note.velocity}`}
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
}, pianoRollNotePropsAreEqual);

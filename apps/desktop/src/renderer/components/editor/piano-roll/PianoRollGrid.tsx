"use client";

import type { RefObject } from "react";
import { pitchToY } from "@/lib/editor/piano-roll";
import type { MidiClip, MidiNote, NoteName, ScaleName } from "@composer/song";
import { cn } from "@composer/ui/lib/utils";
import { PianoRollNote } from "./PianoRollNote";
import { PianoRollPlayhead } from "./PianoRollPlayhead";
import { PIANO_GESTURE_HELP, pianoRollRowClassName } from "./piano-roll-ui";

export type PianoRollGridProps = {
  gridScrollRef: RefObject<HTMLDivElement | null>;
  gridContentRef: RefObject<HTMLDivElement | null>;
  selectedClip: MidiClip | null;
  selectedSourceDuration: number;
  clipPixelWidth: number;
  contentWidth: number;
  rollHeight: number;
  rowHeight: number;
  noteHeight: number;
  pixelsPerBeat: number;
  visiblePitches: readonly number[];
  projectKey: NoteName;
  scale: ScaleName;
  visibleNotes: readonly MidiNote[];
  /** Notes whose copies are being dragged. */
  notesLeftInPlace: readonly MidiNote[];
  beatGridImage: string;
  marqueeRect: {
    left: number;
    top: number;
    right: number;
    bottom: number;
  } | null;
  isDisabled: boolean;
  isPreviewClip: boolean;
  isLockedClip: boolean;
  isNotesEditable: boolean;
  displaySelectedNoteIdSet: ReadonlySet<string>;
  draggingNoteIdSet: ReadonlySet<string> | null;
  getIsNoteDragActive: () => boolean;
  bindNoteElement: (noteId: string) => (element: HTMLElement | null) => void;
  onGridScroll: (event: React.UIEvent<HTMLDivElement>) => void;
  onGridPointerDown: (event: React.PointerEvent<HTMLDivElement>) => void;
  onGridPointerMove: (event: React.PointerEvent<HTMLDivElement>) => void;
  onGridClick: (event: React.MouseEvent<HTMLDivElement>) => void;
  onNotePointerDown: (
    event: React.PointerEvent<HTMLButtonElement>,
    noteId: string,
  ) => void;
  onNoteClick: (note: MidiNote) => void;
};

export function PianoRollGrid({
  gridScrollRef,
  gridContentRef,
  selectedClip,
  selectedSourceDuration,
  clipPixelWidth,
  contentWidth,
  rollHeight,
  rowHeight,
  noteHeight,
  pixelsPerBeat,
  visiblePitches,
  projectKey,
  scale,
  visibleNotes,
  notesLeftInPlace,
  beatGridImage,
  marqueeRect,
  isDisabled,
  isPreviewClip,
  isLockedClip,
  isNotesEditable,
  displaySelectedNoteIdSet,
  draggingNoteIdSet,
  getIsNoteDragActive,
  bindNoteElement,
  onGridScroll,
  onGridPointerDown,
  onGridPointerMove,
  onGridClick,
  onNotePointerDown,
  onNoteClick,
}: PianoRollGridProps) {
  const pointerInteractive = !isDisabled && !isPreviewClip;

  return (
    <div
      ref={gridScrollRef}
      className={cn(
        "editor-piano-roll-grid-scroll editor-scrollbar",
        !isNotesEditable && "is-read-only",
      )}
      onScroll={onGridScroll}
      title={`Scroll: trackpad or wheel · ${PIANO_GESTURE_HELP}`}
    >
      {/* react-doctor-disable-next-line react-doctor/click-events-have-key-events, react-doctor/no-static-element-interactions -- canvas-like MIDI note grid uses pointer events for editing */}
      <div
        ref={gridContentRef}
        className="editor-piano-roll-grid"
        style={{
          "--grid-width": `${contentWidth}px`,
          "--grid-height": `${rollHeight}px`,
        }}
        onPointerDown={pointerInteractive ? onGridPointerDown : undefined}
        onPointerMove={pointerInteractive ? onGridPointerMove : undefined}
        onClick={isDisabled || !isNotesEditable ? undefined : onGridClick}
      >
        {visiblePitches.map((pitch) => (
          <div
            key={pitch}
            className={cn(
              "editor-piano-roll-lane",
              pianoRollRowClassName(pitch, projectKey, scale),
            )}
            style={{
              "--lane-top": `${pitchToY(pitch, rowHeight)}px`,
              "--lane-height": `${rowHeight}px`,
            }}
          />
        ))}
        <div
          className="editor-piano-roll-beat-grid"
          style={{ "--beat-grid-image": beatGridImage }}
          aria-hidden
        />
        {selectedClip && clipPixelWidth < contentWidth && (
          <div
            className="editor-piano-roll-post-roll"
            style={{
              "--post-roll-left": `${clipPixelWidth}px`,
              "--post-roll-width": `${contentWidth - clipPixelWidth}px`,
            }}
            aria-hidden
          />
        )}
        {selectedClip && (
          <PianoRollPlayhead
            scrollRef={gridScrollRef}
            clipStartBeat={selectedClip.startBeat}
            clipDurationBeats={selectedSourceDuration}
            pixelsPerBeat={pixelsPerBeat}
          />
        )}
        {marqueeRect && (
          <div
            className="editor-piano-roll-marquee"
            style={{
              "--marquee-left": `${marqueeRect.left}px`,
              "--marquee-top": `${marqueeRect.top}px`,
              "--marquee-width": `${marqueeRect.right - marqueeRect.left}px`,
              "--marquee-height": `${marqueeRect.bottom - marqueeRect.top}px`,
            }}
            aria-hidden
          />
        )}
        {selectedClip && notesLeftInPlace.length > 0 && (
          <div className="contents" inert aria-hidden>
            {notesLeftInPlace.map((note) => (
              <PianoRollNote
                key={note.id}
                note={note}
                clipStartBeat={selectedClip.startBeat}
                pixelsPerBeat={pixelsPerBeat}
                rowHeight={rowHeight}
                noteHeight={noteHeight}
                isSelected={false}
                isDragging={false}
                isNotesEditable={false}
                isPreviewClip={isPreviewClip}
                isLockedClip={isLockedClip}
                isDisabled
                getIsNoteDragActive={getIsNoteDragActive}
              />
            ))}
          </div>
        )}
        {selectedClip &&
          visibleNotes.map((note) => (
            <PianoRollNote
              key={note.id}
              note={note}
              clipStartBeat={selectedClip.startBeat}
              pixelsPerBeat={pixelsPerBeat}
              rowHeight={rowHeight}
              noteHeight={noteHeight}
              isSelected={displaySelectedNoteIdSet.has(note.id)}
              isDragging={draggingNoteIdSet?.has(note.id) ?? false}
              isNotesEditable={isNotesEditable}
              isPreviewClip={isPreviewClip}
              isLockedClip={isLockedClip}
              isDisabled={isDisabled}
              getIsNoteDragActive={getIsNoteDragActive}
              onNoteElement={bindNoteElement(note.id)}
              onNotePointerDown={onNotePointerDown}
              onNoteClick={onNoteClick}
            />
          ))}
      </div>
    </div>
  );
}

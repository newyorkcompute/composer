"use client";

import { useCallback, useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import {
  dragToVelocityDelta,
  velocityNoteAtPoint,
} from "@/lib/editor/piano-roll-velocity-lane";
import type { MidiClip, MidiNote } from "@composer/song";
import { useRafCoalescedWindowPointerSession } from "./useRafCoalescedWindowPointerSession";

type UsePianoRollVelocityDragOptions = {
  selectedClip: MidiClip | null;
  isNotesEditable: boolean;
  notes: readonly MidiNote[];
  selectedNoteIdSet: ReadonlySet<string>;
  pixelsPerBeat: number;
  setVelocityDelta: (delta: number | null) => void;
  commitVelocityDelta: (delta: number) => void;
  handleNoteSelection: (noteId: string, additive: boolean) => void;
};

/** Drag a velocity bar to change its note, or every selected note when it is one of them. */
export function usePianoRollVelocityDrag(options: UsePianoRollVelocityDragOptions) {
  // Grabbing an unselected note selects it, so the drag must commit with the newer callbacks.
  const latestRef = useRef(options);
  useLayoutEffect(() => {
    latestRef.current = options;
  });
  const beginWindowPointerSession = useRafCoalescedWindowPointerSession();

  return useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const { selectedClip, isNotesEditable, notes, selectedNoteIdSet, pixelsPerBeat } =
        latestRef.current;
      if (!selectedClip || event.button !== 0) return;

      const rect = event.currentTarget.getBoundingClientRect();
      const note = velocityNoteAtPoint({
        notes,
        selectedIds: selectedNoteIdSet,
        clipStartBeat: selectedClip.startBeat,
        pixelsPerBeat,
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      });
      if (!note) return;
      event.preventDefault();

      const additive = event.shiftKey || event.metaKey || event.ctrlKey;
      const wasSelected = selectedNoteIdSet.has(note.id);
      if (additive || !wasSelected) {
        latestRef.current.handleNoteSelection(note.id, additive);
      }
      if (additive || !isNotesEditable) return;

      const startY = event.clientY;
      beginWindowPointerSession({
        pointerId: event.pointerId,
        startClient: { clientX: event.clientX, clientY: startY },
        captureTarget: event.currentTarget,
        onMoveCoalesced: ({ clientY }) => {
          latestRef.current.setVelocityDelta(dragToVelocityDelta(clientY - startY));
        },
        onUp: ({ clientY }, { didExceedThreshold }) => {
          if (didExceedThreshold) {
            latestRef.current.commitVelocityDelta(dragToVelocityDelta(clientY - startY));
          } else if (wasSelected) {
            latestRef.current.handleNoteSelection(note.id, false);
          }
        },
        onCancel: () => latestRef.current.setVelocityDelta(null),
      });
    },
    [beginWindowPointerSession],
  );
}

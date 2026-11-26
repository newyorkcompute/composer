import { pitchToY } from "./piano-roll";
import { beatToPx } from "./zoom";

export type PaintNoteDragPreviewParams = {
  notes: readonly {
    id: string;
    startBeat: number;
    durationBeats: number;
    pitch: number;
  }[];
  selectedIds: readonly string[];
  clipStartBeat: number;
  pixelsPerBeat: number;
  rowHeight: number;
  noteElementsById: ReadonlyMap<string, HTMLElement>;
};

/** Imperatively paint note drag preview geometry on existing DOM nodes. */
export function paintNoteDragPreviewStyles({
  notes,
  selectedIds,
  clipStartBeat,
  pixelsPerBeat,
  rowHeight,
  noteElementsById,
}: PaintNoteDragPreviewParams): void {
  const selected = new Set(selectedIds);
  for (const note of notes) {
    if (!selected.has(note.id)) continue;
    const el = noteElementsById.get(note.id);
    if (!el) continue;
    const relBeat = note.startBeat - clipStartBeat;
    el.style.setProperty(
      "--note-left",
      `${beatToPx(relBeat, pixelsPerBeat)}px`,
    );
    el.style.setProperty(
      "--note-width",
      `${Math.max(beatToPx(note.durationBeats, pixelsPerBeat), 6)}px`,
    );
    el.style.setProperty(
      "--note-top",
      `${pitchToY(note.pitch, rowHeight) + 1}px`,
    );
  }
}

import { useCallback, useLayoutEffect, useRef, type Dispatch, type SetStateAction } from "react";
import type { SongPiece } from "@composer/song";
import { arrangedRange } from "@composer/song/arrange-bars";
import { barRangeToCycleRange, type CycleBeatRange } from "@/lib/editor/cycle-range-edit";

/** Each entry rearranges the song that the one before it leaves. */
export type MoveCycleWithBars = (
  arrangements: readonly (readonly SongPiece[])[],
  barLength: number,
) => void;

interface CycleMove {
  from: CycleBeatRange;
  to: CycleBeatRange;
  /** What the song was at before and after. Not known until the edit is in the store. */
  revisions?: { before: number; after: number };
}

/**
 * Moves the cycle along when the bars under it move, and back when that is undone. The
 * cycle is not part of the song, so Undo does not do that by itself.
 */
export function useCycleWithSong(
  contentRevision: number,
  cycleRange: CycleBeatRange | null,
  setCycleRange: Dispatch<SetStateAction<CycleBeatRange | null>>,
) {
  const movesRef = useRef<CycleMove[]>([]);
  const revisionRef = useRef(contentRevision);
  const cycleRangeRef = useRef(cycleRange);
  useLayoutEffect(() => {
    cycleRangeRef.current = cycleRange;
  });

  useLayoutEffect(() => {
    const before = revisionRef.current;
    if (before === contentRevision) return;
    revisionRef.current = contentRevision;
    const latest = movesRef.current.at(-1);
    if (latest && !latest.revisions) {
      latest.revisions = { before, after: contentRevision };
      return;
    }
    for (const { from, to, revisions } of movesRef.current) {
      const isUndo = revisions?.after === before && revisions.before === contentRevision;
      const isRedo = revisions?.before === before && revisions.after === contentRevision;
      if (!isUndo && !isRedo) continue;
      const [left, next] = isUndo ? [to, from] : [from, to];
      // Unless the user has moved it meanwhile.
      setCycleRange((current) => (current === left ? next : current));
    }
  }, [contentRevision, setCycleRange]);

  /** Call it just before the edit that moves the bars. */
  const moveCycleWithBars = useCallback<MoveCycleWithBars>(
    (arrangements, barLength) => {
      const from = cycleRangeRef.current;
      if (!from) return;
      const bars = { startBar: from.startBeat / barLength, endBar: from.endBeat / barLength };
      const moved = arrangements.reduce(
        (range, pieces) => arrangedRange(range, pieces) ?? range,
        bars,
      );
      if (moved.startBar === bars.startBar && moved.endBar === bars.endBar) return;
      const to = barRangeToCycleRange(moved, barLength);
      movesRef.current.push({ from, to });
      setCycleRange(to);
    },
    [setCycleRange],
  );

  /** Whether the song put the cycle here, and not the user. */
  const wasMovedWithSong = useCallback(
    (range: CycleBeatRange) =>
      movesRef.current.some(({ from, to }) => range === from || range === to),
    [],
  );

  return { moveCycleWithBars, wasMovedWithSong };
}

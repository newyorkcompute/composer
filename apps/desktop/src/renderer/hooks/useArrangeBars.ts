import { useCallback } from "react";
import type { BarRange, SongPiece } from "@composer/song";
import { arrangedRange, canArrangeBars } from "@composer/song/arrange-bars";
import { barBeats } from "@composer/song/time-signature";
import { barRangeToCycleRange } from "@/lib/editor/cycle-range-edit";
import { useArrangementSession, useSetSelectionBarRange } from "./useArrangementSession";
import { useProjectStore } from "./useProjectStore";

/** Rearranges the bars of the whole song in one undo step. The cycle stays over its music. */
export function useArrangeBars() {
  const { project, dispatch } = useProjectStore();
  const { cycleRange, moveCycleWithSong } = useArrangementSession();
  const setSelectionBarRange = useSetSelectionBarRange();

  return useCallback(
    (pieces: readonly SongPiece[], selects?: BarRange) => {
      if (!canArrangeBars(project, pieces)) return;
      dispatch({
        type: "COMMIT_PATCHES",
        patches: [{ type: "arrangeBars", pieces, idSeed: crypto.randomUUID() }],
      });
      if (selects) setSelectionBarRange(selects, { trackIds: [], clipIds: [], noteIds: [] });

      if (!cycleRange) return;
      const barLength = barBeats(project.timeSignature);
      const cycleBars = {
        startBar: cycleRange.startBeat / barLength,
        endBar: cycleRange.endBeat / barLength,
      };
      const moved = arrangedRange(cycleBars, pieces) ?? cycleBars;
      if (moved.startBar === cycleBars.startBar && moved.endBar === cycleBars.endBar) return;
      moveCycleWithSong(cycleRange, barRangeToCycleRange(moved, barLength));
    },
    [cycleRange, dispatch, moveCycleWithSong, project, setSelectionBarRange],
  );
}

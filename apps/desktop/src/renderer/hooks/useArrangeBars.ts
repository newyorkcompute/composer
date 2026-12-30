import { useCallback } from "react";
import type { BarRange, SongPiece } from "@composer/song";
import { canArrangeBars } from "@composer/song/arrange-bars";
import { barBeats } from "@composer/song/time-signature";
import { useArrangementSession, useSetSelectionBarRange } from "./useArrangementSession";
import { useProjectStore } from "./useProjectStore";

/** Rearranges the bars of the whole song in one undo step. The cycle stays over its music. */
export function useArrangeBars() {
  const { project, dispatch } = useProjectStore();
  const { moveCycleWithBars } = useArrangementSession();
  const setSelectionBarRange = useSetSelectionBarRange();

  return useCallback(
    (pieces: readonly SongPiece[], selects?: BarRange) => {
      if (!canArrangeBars(project, pieces)) return;
      moveCycleWithBars([pieces], barBeats(project.timeSignature));
      dispatch({
        type: "COMMIT_PATCHES",
        patches: [{ type: "arrangeBars", pieces, idSeed: crypto.randomUUID() }],
      });
      if (selects) setSelectionBarRange(selects, { trackIds: [], clipIds: [], noteIds: [] });
    },
    [dispatch, moveCycleWithBars, project, setSelectionBarRange],
  );
}

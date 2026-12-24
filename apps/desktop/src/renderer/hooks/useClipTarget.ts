import { useCallback, useState } from "react";

import { useProjectStore } from "@/hooks/useProjectStore";
import type { BarRange, Project, TrackId } from "@composer/song";

type ClipTarget = { clipId: string; trackId: TrackId; barRange?: BarRange };

/**
 * The clip a chat action is attached to. `reconcile` follows project changes:
 * it returns the same target when nothing changed, or null once the clip is gone.
 */
export function useClipTarget<Target extends ClipTarget>(
  reconcile: (project: Project, target: Target) => Target | null,
) {
  const { project, dispatch } = useProjectStore();
  const [storedTarget, setTarget] = useState<Target | null>(null);
  const target = storedTarget && reconcile(project, storedTarget);
  // Stored, so that undoing a deletion does not attach the clip again.
  if (target !== storedTarget) setTarget(target);

  const openTarget = useCallback(
    (next: Target) => {
      setTarget(next);
      dispatch({
        type: "SET_SELECTION",
        selection: {
          ...project.selection,
          trackIds: [next.trackId],
          clipIds: [next.clipId],
          ...(next.barRange && { barRange: next.barRange }),
        },
      });
    },
    [dispatch, project],
  );

  const clearTarget = useCallback(() => setTarget(null), []);

  return { target, openTarget, clearTarget };
}

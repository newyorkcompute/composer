import { useCallback, useSyncExternalStore } from "react";
import {
  getTrackInsertWarnings,
  subscribeTrackInsertWarnings,
} from "@/lib/audio/track-insert-warning-store";

/** Live insert/runtime warnings for one track. */
export function useTrackInsertWarnings(trackId: string) {
  const subscribe = useCallback(
    (listener: () => void) => subscribeTrackInsertWarnings(listener),
    [],
  );
  const getSnapshot = useCallback(
    () => getTrackInsertWarnings(trackId),
    [trackId],
  );
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

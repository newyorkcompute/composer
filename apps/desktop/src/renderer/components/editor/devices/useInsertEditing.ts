import { useEffect, useRef, useState } from "react";
import { playbackEngine } from "@/lib/audio/playback-engine";
import type { StoreAction, Track } from "@/lib/project";
import { trackInsertsSignature, type TrackInserts } from "@composer/desktop/shared/track-inserts";

export interface InsertEditing {
  /** The devices as they sound now, with any change still being dragged. */
  inserts: TrackInserts;
  /** A new drag starts. */
  begin(): void;
  /** Hear and see a change while it is dragged. Undo doesn't see it yet. */
  preview(next: TrackInserts): void;
  /** Keep a change, or whatever is being previewed. It becomes one undo step. */
  commit(next?: TrackInserts): void;
  /** Go back to how it was. The rest of the drag does nothing. */
  cancel(): void;
}

export function useInsertEditing(
  track: Track,
  dispatch: (action: StoreAction) => void,
): InsertEditing {
  const [draft, setDraft] = useState<TrackInserts | null>(null);
  const draftRef = useRef<TrackInserts | null>(null);
  const isCancelledRef = useRef(false);

  const setCurrentDraft = (next: TrackInserts | null) => {
    draftRef.current = next;
    setDraft(next);
  };

  const commit = (next: TrackInserts | null = draftRef.current) => {
    isCancelledRef.current = false;
    if (draftRef.current) setCurrentDraft(null);
    if (!next || trackInsertsSignature(next) === trackInsertsSignature(track.inserts)) return;
    dispatch({ type: "SET_TRACK_INSERTS", trackId: track.id, inserts: next });
  };

  // Closing the panel or picking another track mid-drag keeps the change.
  const commitRef = useRef(commit);
  useEffect(() => {
    commitRef.current = commit;
  });
  useEffect(() => () => commitRef.current(), []);

  return {
    inserts: draft ?? track.inserts,
    begin() {
      isCancelledRef.current = false;
    },
    preview(next) {
      if (isCancelledRef.current || track.locked) return;
      setCurrentDraft(next);
      playbackEngine.previewTrackInserts(track.id, next);
    },
    commit,
    cancel() {
      if (!draftRef.current) return;
      isCancelledRef.current = true;
      setCurrentDraft(null);
      playbackEngine.previewTrackInserts(track.id, track.inserts);
    },
  };
}

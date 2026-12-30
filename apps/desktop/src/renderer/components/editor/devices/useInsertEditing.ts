import { useEffect, useRef, useState } from "react";
import { audioEngine } from "@/lib/audio/audio-engine";
import type { DeviceChannel, StoreAction } from "@composer/song";
import { trackInsertsSignature, withPluginStatesOf, type TrackInserts } from "@composer/song/track-inserts";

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
  channel: DeviceChannel,
  dispatch: (action: StoreAction) => void,
): InsertEditing {
  const [draft, setDraft] = useState<TrackInserts | null>(null);
  const draftRef = useRef<TrackInserts | null>(null);
  const isCancelledRef = useRef(false);

  const setCurrentDraft = (next: TrackInserts | null) => {
    draftRef.current = next;
    setDraft(next);
  };

  const commit = (wanted: TrackInserts | null = draftRef.current) => {
    const next = wanted && withPluginStatesOf(wanted, channel.inserts);
    isCancelledRef.current = false;
    if (draftRef.current) setCurrentDraft(null);
    if (!next || trackInsertsSignature(next) === trackInsertsSignature(channel.inserts)) return;
    dispatch({ type: "SET_CHANNEL_INSERTS", channelId: channel.id, inserts: next });
  };

  // Closing the panel or picking another channel mid-drag keeps the change. A drag also ends with
  // the devices as they are by then, since a plugin's window can change one meanwhile.
  const commitRef = useRef(commit);
  useEffect(() => {
    commitRef.current = commit;
  });
  useEffect(() => () => commitRef.current(), []);

  return {
    inserts: draft ?? channel.inserts,
    begin() {
      isCancelledRef.current = false;
    },
    preview(wanted) {
      if (isCancelledRef.current || channel.locked) return;
      const next = withPluginStatesOf(wanted, channel.inserts);
      setCurrentDraft(next);
      audioEngine.previewInserts(channel.id, next);
    },
    commit: (next) => commitRef.current(next),
    cancel() {
      if (!draftRef.current) return;
      isCancelledRef.current = true;
      setCurrentDraft(null);
      audioEngine.previewInserts(channel.id, channel.inserts);
    },
  };
}

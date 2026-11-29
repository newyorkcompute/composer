"use client";

import type { RefObject } from "react";
import { TRACK_INSERT_SLOT_ORDER } from "@composer/desktop/shared/track-inserts";
import type { StoreAction, Track } from "@/lib/project";
import { TrackInsertSlotSection } from "./TrackInsertSlotSection";

type TrackInsertChainProps = {
  track: Track;
  dispatch: (action: StoreAction) => void;
  firstToggleRef?: RefObject<HTMLButtonElement | null>;
};

/** Horizontal EQ → Compressor → Reverb device modules for one track. */
export function TrackInsertChain({
  track,
  dispatch,
  firstToggleRef,
}: TrackInsertChainProps) {
  return (
    <div className="editor-track-insert-chain" role="list" aria-label="Device chain">
      {TRACK_INSERT_SLOT_ORDER.map((slot, index) => (
        <div key={slot} className="editor-track-insert-chain-item" role="listitem">
          <TrackInsertSlotSection
            trackId={track.id}
            trackName={track.name}
            slot={slot}
            slotState={track.inserts[slot]}
            locked={track.locked}
            dispatch={dispatch}
            toggleRef={index === 0 ? firstToggleRef : undefined}
          />
        </div>
      ))}
    </div>
  );
}

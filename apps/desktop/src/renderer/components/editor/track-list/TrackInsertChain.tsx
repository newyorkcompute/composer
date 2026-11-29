"use client";

import type { RefObject } from "react";
import { TRACK_INSERT_SLOT_ORDER } from "@composer/desktop/shared/track-inserts";
import type { StoreAction, Track } from "@/lib/project";
import { TrackInsertSlotSection } from "./TrackInsertSlotSection";

type TrackInsertChainProps = {
  track: Track;
  dispatch: (action: StoreAction) => void;
  firstToggleRef?: RefObject<HTMLButtonElement | null>;
  surface?: "rack" | "popover";
};

/** Horizontal EQ → Compressor → Reverb device modules for one track. */
export function TrackInsertChain({
  track,
  dispatch,
  firstToggleRef,
  surface = "rack",
}: TrackInsertChainProps) {
  return (
    <ul className="editor-track-insert-chain" aria-label="Device chain">
      {TRACK_INSERT_SLOT_ORDER.map((slot, index) => (
        <li key={slot} className="editor-track-insert-chain-item">
          <TrackInsertSlotSection
            trackId={track.id}
            trackName={track.name}
            slot={slot}
            slotState={track.inserts[slot]}
            locked={track.locked}
            dispatch={dispatch}
            toggleRef={index === 0 ? firstToggleRef : undefined}
            surface={surface}
          />
        </li>
      ))}
    </ul>
  );
}

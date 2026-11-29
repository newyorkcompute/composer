"use client";

import type { RefObject } from "react";
import {
  TRACK_INSERT_PARAM_SPECS,
  TRACK_INSERT_SLOT_LABELS,
  type TrackInsertSlotId,
  type TrackInserts,
} from "@composer/desktop/shared/track-inserts";
import type { StoreAction } from "@/lib/project";
import { createSetTrackInsertParamAction } from "./dispatch-track-insert-param";
import { TrackInsertParamKnob } from "./TrackInsertParamKnob";

type TrackInsertSlotSectionProps = {
  trackId: string;
  trackName: string;
  slot: TrackInsertSlotId;
  slotState: TrackInserts[TrackInsertSlotId];
  locked: boolean;
  dispatch: (action: StoreAction) => void;
  toggleRef?: RefObject<HTMLButtonElement | null>;
  surface?: "rack" | "popover";
};

export function TrackInsertSlotSection({
  trackId,
  trackName,
  slot,
  slotState,
  locked,
  dispatch,
  toggleRef,
  surface = "rack",
}: TrackInsertSlotSectionProps) {
  const enabled = !slotState.bypass;
  const disabled = locked;

  const toggleEnabled = () => {
    if (disabled) return;
    dispatch({
      type: "SET_TRACK_INSERT_BYPASS",
      trackId,
      slot,
      bypass: enabled,
    });
  };

  const resetSlot = () => {
    if (disabled) return;
    dispatch({
      type: "RESET_TRACK_INSERT",
      trackId,
      slot,
      preserveBypass: true,
    });
  };

  return (
    <section
      className={`editor-track-insert-slot editor-track-insert-slot-${slot}${
        enabled ? " is-enabled" : " is-bypassed"
      }`}
      data-slot={slot}
      data-enabled={enabled ? "true" : "false"}
      aria-labelledby={`${surface}-${trackId}-${slot}-heading`}
    >
      <div className="editor-track-insert-slot-header">
        <button
          ref={toggleRef}
          type="button"
          className="editor-track-insert-power"
          onClick={toggleEnabled}
          disabled={disabled}
          aria-pressed={enabled}
          aria-label={`${enabled ? "Disable" : "Enable"} ${TRACK_INSERT_SLOT_LABELS[slot]}`}
          title={enabled ? "Enabled" : "Bypassed"}
        />
        <h3
          id={`${surface}-${trackId}-${slot}-heading`}
          className="editor-track-insert-slot-title"
        >
          {TRACK_INSERT_SLOT_LABELS[slot]}
        </h3>
        <div className="editor-track-insert-slot-actions">
          <button
            type="button"
            className="editor-track-insert-reset"
            onClick={resetSlot}
            disabled={disabled}
            aria-label={`Reset ${TRACK_INSERT_SLOT_LABELS[slot]}`}
          >
            Reset
          </button>
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        {enabled ? "Active in chain" : "Bypassed (dry)"}
      </p>
      <div className="editor-track-insert-params">
        {TRACK_INSERT_PARAM_SPECS[slot].map((spec) => {
          const paramValue = slotState[spec.name as keyof typeof slotState];
          if (typeof paramValue !== "number") return null;

          return (
            <TrackInsertParamKnob
              key={spec.name}
              trackId={trackId}
              trackName={trackName}
              slot={slot}
              spec={spec}
              value={paramValue}
              disabled={disabled}
              surface={surface}
              onCommit={(nextValue) => {
                dispatch(
                  createSetTrackInsertParamAction(
                    trackId,
                    slot,
                    spec.name,
                    nextValue,
                  ),
                );
              }}
            />
          );
        })}
      </div>
    </section>
  );
}

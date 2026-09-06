"use client";

import type { RefObject } from "react";
import {
  TRACK_INSERT_PARAM_SPECS,
  TRACK_INSERT_SLOT_LABELS,
  type TrackInsertSlotId,
  type TrackInserts,
} from "@composer/desktop/shared/track-inserts";
import type { StoreAction } from "@/lib/project";
import { TrackInsertParamSlider } from "./TrackInsertParamSlider";

type TrackInsertSlotSectionProps = {
  trackId: string;
  trackName: string;
  slot: TrackInsertSlotId;
  slotState: TrackInserts[TrackInsertSlotId];
  locked: boolean;
  dispatch: (action: StoreAction) => void;
  toggleRef?: RefObject<HTMLButtonElement | null>;
};

export function TrackInsertSlotSection({
  trackId,
  trackName,
  slot,
  slotState,
  locked,
  dispatch,
  toggleRef,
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
      className="editor-track-insert-slot"
      aria-labelledby={`${trackId}-${slot}-heading`}
    >
      <div className="editor-track-insert-slot-header">
        <h3
          id={`${trackId}-${slot}-heading`}
          className="editor-track-insert-slot-title"
        >
          {TRACK_INSERT_SLOT_LABELS[slot]}
        </h3>
        <div className="editor-track-insert-slot-actions">
          <button
            ref={toggleRef}
            type="button"
            className="editor-track-insert-toggle"
            onClick={toggleEnabled}
            disabled={disabled}
            aria-pressed={enabled}
            aria-label={`${enabled ? "Disable" : "Enable"} ${TRACK_INSERT_SLOT_LABELS[slot]}`}
          >
            {enabled ? "Enabled" : "Bypassed"}
          </button>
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
      <p className="editor-track-insert-slot-status" aria-live="polite">
        {enabled ? "Active in chain" : "Bypassed (dry)"}
      </p>
      <div className="editor-track-insert-params">
        {TRACK_INSERT_PARAM_SPECS[slot].map((spec) => {
          const paramValue = slotState[spec.name as keyof typeof slotState];
          if (typeof paramValue !== "number") return null;

          return (
            <TrackInsertParamSlider
              key={spec.name}
              trackId={trackId}
              trackName={trackName}
              slot={slot}
              spec={spec}
              value={paramValue}
              disabled={disabled}
              onCommit={(nextValue) => {
                if (slot === "eq") {
                  dispatch({
                    type: "SET_TRACK_INSERT_PARAM",
                    trackId,
                    slot: "eq",
                    param: spec.name as "lowDb" | "midDb" | "highDb",
                    value: nextValue,
                  });
                  return;
                }
                if (slot === "compressor") {
                  dispatch({
                    type: "SET_TRACK_INSERT_PARAM",
                    trackId,
                    slot: "compressor",
                    param: spec.name as
                      | "thresholdDb"
                      | "ratio"
                      | "attackSeconds"
                      | "releaseSeconds"
                      | "kneeDb",
                    value: nextValue,
                  });
                  return;
                }
                dispatch({
                  type: "SET_TRACK_INSERT_PARAM",
                  trackId,
                  slot: "reverb",
                  param: spec.name as "decaySeconds" | "preDelaySeconds" | "wet",
                  value: nextValue,
                });
              }}
            />
          );
        })}
      </div>
    </section>
  );
}

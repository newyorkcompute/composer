"use client";

import { RotaryKnob } from "@/components/ui/rotary-knob";
import { formatTrackInsertParamValue } from "@/lib/editor/track-insert-format";
import type {
  TrackInsertParamSpec,
  TrackInsertSlotId,
} from "@composer/desktop/shared/track-inserts";
import { useTrackInsertParamDraft } from "./useTrackInsertParamDraft";

type TrackInsertParamKnobProps = {
  trackId: string;
  trackName: string;
  slot: TrackInsertSlotId;
  spec: TrackInsertParamSpec;
  value: number;
  disabled?: boolean;
  /** Distinguishes docked rack vs FX popover so control ids stay unique. */
  surface?: "rack" | "popover";
  onCommit: (value: number) => void;
};

export function TrackInsertParamKnob({
  trackId,
  trackName,
  slot,
  spec,
  value,
  disabled = false,
  surface = "rack",
  onCommit,
}: TrackInsertParamKnobProps) {
  const { draftValue, setDraftValue, beginDrag, cancelDrag, commitDrag, handleBlur } =
    useTrackInsertParamDraft(value, onCommit);
  const formattedValue = formatTrackInsertParamValue(spec, draftValue);
  const controlId = `${surface}-${trackId}-${slot}-${spec.name}`;
  const bipolar = spec.min < 0 && spec.max > 0;

  return (
    <div className="editor-track-insert-param-knob">
      <label className="editor-track-insert-param-label" htmlFor={controlId}>
        {spec.label}
      </label>
      <RotaryKnob
        id={controlId}
        value={draftValue}
        min={spec.min}
        max={spec.max}
        step={spec.step}
        disabled={disabled}
        bipolar={bipolar}
        aria-label={`${trackName} ${spec.label}`}
        aria-valuetext={formattedValue}
        onValueChange={setDraftValue}
        onValueCommit={(next) => commitDrag([next])}
        onPointerDragStart={beginDrag}
        onPointerDragCancel={cancelDrag}
        onBlur={handleBlur}
      />
      <span className="editor-track-insert-param-value" aria-hidden>
        {formattedValue}
      </span>
    </div>
  );
}

"use client";

import { Slider } from "@/components/ui/slider";
import { formatTrackInsertParamValue } from "@/lib/editor/track-insert-format";
import type { TrackInsertParamSpec, TrackInsertSlotId } from "@composer/desktop/shared/track-inserts";
import { useTrackInsertParamDraft } from "./useTrackInsertParamDraft";

type TrackInsertParamSliderProps = {
  trackId: string;
  trackName: string;
  slot: TrackInsertSlotId;
  spec: TrackInsertParamSpec;
  value: number;
  disabled?: boolean;
  onCommit: (value: number) => void;
};

export function TrackInsertParamSlider({
  trackId,
  trackName,
  slot,
  spec,
  value,
  disabled = false,
  onCommit,
}: TrackInsertParamSliderProps) {
  const { draftValue, setDraftValue, beginDrag, cancelDrag, commitDrag, handleBlur } =
    useTrackInsertParamDraft(value, onCommit);
  const formattedValue = formatTrackInsertParamValue(spec, draftValue);
  const controlId = `${trackId}-${slot}-${spec.name}`;

  return (
    <div className="editor-track-insert-param">
      <div className="editor-track-insert-param-header">
        <label className="editor-track-insert-param-label" htmlFor={controlId}>
          {spec.label}
        </label>
        <span className="editor-track-insert-param-value" aria-hidden>
          {formattedValue}
        </span>
      </div>
      <Slider
        id={controlId}
        className="editor-track-insert-param-slider"
        min={spec.min}
        max={spec.max}
        step={spec.step}
        value={[draftValue]}
        disabled={disabled}
        onValueChange={([nextValue]) => setDraftValue(nextValue)}
        onValueCommit={commitDrag}
        onPointerDown={beginDrag}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape") {
            event.preventDefault();
            cancelDrag();
          }
        }}
        onBlur={handleBlur}
        aria-label={`${trackName} ${spec.label}`}
        aria-valuetext={formattedValue}
      />
    </div>
  );
}

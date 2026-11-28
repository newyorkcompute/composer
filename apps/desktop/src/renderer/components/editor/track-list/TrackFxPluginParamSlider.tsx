"use client";

import { Slider } from "@/components/ui/slider";
import { formatTrackInsertParamValue } from "@/lib/editor/track-insert-format";
import type { PluginParamSpec } from "@composer/desktop/shared/plugins";
import { useTrackInsertParamDraft } from "./useTrackInsertParamDraft";

type TrackFxPluginParamSliderProps = {
  trackId: string;
  trackName: string;
  instanceId: string;
  pluginName: string;
  spec: PluginParamSpec;
  value: number;
  disabled?: boolean;
  onCommit: (value: number) => void;
};

export function TrackFxPluginParamSlider({
  trackId,
  trackName,
  instanceId,
  pluginName,
  spec,
  value,
  disabled = false,
  onCommit,
}: TrackFxPluginParamSliderProps) {
  const { draftValue, setDraftValue, beginDrag, cancelDrag, commitDrag, handleBlur } =
    useTrackInsertParamDraft(value, onCommit);
  const formattedValue = formatTrackInsertParamValue(spec, draftValue);
  const controlId = `${trackId}-${instanceId}-${spec.name}`;

  return (
    <div>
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
        editor="insert"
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
        aria-label={`${trackName} ${pluginName} ${spec.label}`}
        aria-valuetext={formattedValue}
      />
    </div>
  );
}

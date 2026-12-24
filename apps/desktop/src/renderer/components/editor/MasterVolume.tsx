"use client";

import { Slider } from "@/components/ui/slider";
import { useDraftValue } from "@/hooks/useDraftValue";
import { useProjectContent } from "@/hooks/useProjectStore";
import {
  formatTrackVolumeDb,
  formatTrackVolumeValue,
  linearTrackVolumeToDb,
} from "@/lib/audio/track-volume";

export function MasterVolume() {
  const { project, dispatch } = useProjectContent();
  const { value, setDraft, clearDraft } = useDraftValue(project.masterVolume);
  const valueDb = linearTrackVolumeToDb(value);

  return (
    <div className="editor-master-volume">
      <span className="editor-master-volume-label">Master</span>
      <Slider
        editor="master"
        min={0}
        max={1}
        step={0.01}
        value={[value]}
        onValueChange={([volume]) => setDraft(volume)}
        onValueCommit={([volume]) => {
          clearDraft();
          dispatch({ type: "SET_MASTER_VOLUME", volume });
        }}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape") {
            event.preventDefault();
            clearDraft();
          }
        }}
        onBlur={clearDraft}
        aria-label="Master volume"
        aria-valuetext={formatTrackVolumeDb(valueDb)}
      />
      <span className="editor-track-volume-value" aria-hidden>
        {formatTrackVolumeValue(valueDb)}
      </span>
    </div>
  );
}

"use client";

import { EditorButton, TrackDevicesButton } from "@/components/ui/editor-chrome";
import { Slider } from "@/components/ui/slider";
import { useDraftValue } from "@/hooks/useDraftValue";
import { useProjectContent } from "@/hooks/useProjectStore";
import {
  formatTrackVolumeDb,
  formatTrackVolumeValue,
  linearTrackVolumeToDb,
} from "@/lib/audio/track-volume";
import { MASTER_CHANNEL_NAME } from "@composer/desktop/shared/mix-channels";
import { activeInserts } from "@composer/desktop/shared/track-inserts";

export function MasterVolume({ onOpenDevices }: { onOpenDevices: () => void }) {
  const { project, dispatch } = useProjectContent();
  const { value, setDraft, clearDraft } = useDraftValue(project.masterVolume);
  const activeInsertCount = activeInserts(project.masterInserts).length;
  const valueDb = linearTrackVolumeToDb(value);

  return (
    <div className="editor-master-volume">
      <EditorButton editor="master-name" onClick={onOpenDevices} title="Effects on the whole mix">
        {MASTER_CHANNEL_NAME}
      </EditorButton>
      <TrackDevicesButton
        active={activeInsertCount > 0}
        onClick={onOpenDevices}
        aria-label={`Master FX ${activeInsertCount} on`}
        title="Effects on the whole mix"
      >
        FX{activeInsertCount > 0 ? ` ${activeInsertCount}` : null}
      </TrackDevicesButton>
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

"use client";

import { EditorButton, EditorSlider, TrackDevicesButton } from "@/components/ui/editor-chrome";
import { useDraftValue } from "@/hooks/useDraftValue";
import { useAutomationLaneUi } from "@/hooks/useAutomationLaneUi";
import { useProjectContent } from "@/hooks/useProjectStore";
import { showAutomationLane } from "@/lib/editor/automation-lane-ui-store";
import { fadeOutSong, masterChannel } from "@composer/song";
import { volumeTargetOf } from "@composer/song/automation-targets";
import {
  formatTrackVolumeDb,
  formatTrackVolumeValue,
  linearTrackVolumeToDb,
} from "@composer/song/track-volume";
import { MASTER_CHANNEL_NAME } from "@composer/song/mix-channels";
import { activeInserts } from "@composer/song/track-inserts";
import { TrackAutomationPopover } from "./track-list/TrackAutomationPopover";

export function MasterVolume({
  onOpenDevices,
  onFadeOut,
}: {
  onOpenDevices: () => void;
  /** Brings the end of the song into view, where the new curve is. */
  onFadeOut: () => void;
}) {
  const { project, dispatch } = useProjectContent();
  const { value, setDraft, clearDraft } = useDraftValue(project.masterVolume);
  const activeInsertCount = activeInserts(project.masterInserts).length;
  const master = masterChannel(project);
  const automationUi = useAutomationLaneUi();
  const valueDb = linearTrackVolumeToDb(value);

  const fadeOut = () => {
    const automation = fadeOutSong(project);
    if (automation) {
      dispatch({
        type: "COMMIT_PATCHES",
        patches: [{ type: "setChannelMix", channelId: master.id, mix: { automation } }],
      });
    }
    showAutomationLane(master.id, volumeTargetOf(master));
    onFadeOut();
  };

  return (
    <div className="editor-master-volume">
      <EditorButton editor="master-name" onClick={onOpenDevices} title="Effects on the whole mix">
        {MASTER_CHANNEL_NAME}
      </EditorButton>
      <TrackAutomationPopover
        channel={master}
        project={project}
        dispatch={dispatch}
        automationUi={automationUi}
        onFadeOut={project.tracks.some(({ clips }) => clips.length > 0) ? fadeOut : undefined}
      />
      <TrackDevicesButton
        active={activeInsertCount > 0}
        onClick={onOpenDevices}
        aria-label={`Master FX ${activeInsertCount} on`}
        title="Effects on the whole mix"
      >
        FX{activeInsertCount > 0 ? ` ${activeInsertCount}` : null}
      </TrackDevicesButton>
      <EditorSlider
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

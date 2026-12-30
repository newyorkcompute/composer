"use client";

import { ChevronDown, ChevronRight } from "lucide-react";
import { EditorButton } from "@/components/ui/editor-chrome";
import { resolveTrackAccentColor } from "@/lib/editor/track-accent-color";
import type { AutomationLaneUiSnapshot } from "@/lib/editor/automation-lane-ui-store";
import { groupChannel, type Project, type StoreAction, type TrackGroup } from "@composer/song";
import { ChannelRow, type ChannelRowProps } from "./ChannelRow";
import { RowMixButton } from "./RowButtons";
import { TrackAutomationPopover } from "./TrackAutomationPopover";

/** The header of a track group, above the headers of its tracks. */
export function GroupRow({
  group,
  isAudible,
  project,
  automationUi,
  dispatch,
  ...row
}: ChannelRowProps & {
  group: TrackGroup;
  isAudible: boolean;
  project: Pick<Project, "lengthBars" | "timeSignature">;
  automationUi: AutomationLaneUiSnapshot;
  dispatch: (action: StoreAction) => void;
}) {
  const groupId = group.id;
  const Arrow = group.collapsed ? ChevronRight : ChevronDown;

  return (
    <ChannelRow
      {...row}
      channel={group}
      label={`${group.name} group`}
      accentColor={resolveTrackAccentColor(group)}
      isAudible={isAudible}
      beforeName={
        <EditorButton
          editor="group-fold"
          onClick={() =>
            dispatch({ type: "SET_GROUP_COLLAPSED", groupId, collapsed: !group.collapsed })
          }
          aria-label={`${group.name} tracks`}
          aria-expanded={!group.collapsed}
          title={group.collapsed ? "Show the tracks" : "Fold the tracks away"}
        >
          <Arrow size={14} aria-hidden />
        </EditorButton>
      }
      mixButtons={
        <>
          <RowMixButton
            kind="mute"
            noun="group"
            pressed={group.mute}
            onToggle={() =>
              dispatch({ type: "UPDATE_TRACK_GROUP", groupId, changes: { mute: !group.mute } })
            }
          />
          <RowMixButton
            kind="solo"
            noun="group"
            pressed={group.solo}
            onToggle={() =>
              dispatch({ type: "SET_CHANNEL_SOLO", channelIds: [groupId], solo: !group.solo })
            }
          />
        </>
      }
      automationButton={
        <TrackAutomationPopover
          channel={groupChannel(group)}
          project={project}
          dispatch={dispatch}
          automationUi={automationUi}
        />
      }
      onVolumeChange={(volume) =>
        dispatch({ type: "UPDATE_TRACK_GROUP", groupId, changes: { volume } })
      }
    />
  );
}

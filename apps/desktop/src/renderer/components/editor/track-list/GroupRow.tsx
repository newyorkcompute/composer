"use client";

import { ChevronDown, ChevronRight } from "lucide-react";
import { EditorButton, trackHeaderClassName } from "@/components/ui/editor-chrome";
import { resolveTrackAccentColor } from "@/lib/editor/track-accent-color";
import { getTrackRowDensity } from "@/lib/editor/track-list";
import type { StoreAction, TrackGroup } from "@/lib/project";
import { RowDevicesButton, RowMixButton } from "./RowButtons";
import { RowFader } from "./RowFader";

/** The header of a track group, above the headers of its tracks. */
export function GroupRow({
  group,
  isSelected,
  isAudible,
  trackRowHeight,
  dispatch,
  onOpenDevices,
}: {
  group: TrackGroup;
  isSelected: boolean;
  isAudible: boolean;
  trackRowHeight: number;
  dispatch: (action: StoreAction) => void;
  onOpenDevices: (channelId: string) => void;
}) {
  const Arrow = group.collapsed ? ChevronRight : ChevronDown;
  const open = () => onOpenDevices(group.id);

  return (
    <div
      className={trackHeaderClassName({
        selected: isSelected,
        inaudible: !isAudible,
        density: getTrackRowDensity(trackRowHeight),
      })}
      style={{
        "--track-row-height": `${trackRowHeight}px`,
        "--track-accent": resolveTrackAccentColor(group),
      }}
      role="group"
      aria-label={`${group.name} group`}
      data-group-id={group.id}
    >
      <div className="editor-track-color-bar" aria-hidden />
      <div className="editor-track-identity">
        <div className="editor-track-name-row">
          <EditorButton
            editor="group-fold"
            onClick={() =>
              dispatch({
                type: "SET_GROUP_COLLAPSED",
                groupId: group.id,
                collapsed: !group.collapsed,
              })
            }
            aria-label={`${group.name} tracks`}
            aria-expanded={!group.collapsed}
            title={group.collapsed ? "Show the tracks" : "Fold the tracks away"}
          >
            <Arrow size={14} aria-hidden />
          </EditorButton>
          <span className="editor-track-name" title={group.name}>
            {group.name}
          </span>
        </div>
      </div>
      <div className="editor-track-ms">
        <RowMixButton
          kind="mute"
          noun="group"
          pressed={group.mute}
          onToggle={() =>
            dispatch({
              type: "UPDATE_TRACK_GROUP",
              groupId: group.id,
              changes: { mute: !group.mute },
            })
          }
        />
        <RowMixButton
          kind="solo"
          noun="group"
          pressed={group.solo}
          onToggle={() =>
            dispatch({ type: "SET_CHANNEL_SOLO", channelId: group.id, solo: !group.solo })
          }
        />
      </div>
      <div className="editor-track-fx">
        <RowDevicesButton channel={group} onOpen={open} />
      </div>
      <div className="editor-track-mix-controls">
        <RowFader
          channel={group}
          onCommit={(volume) =>
            dispatch({ type: "UPDATE_TRACK_GROUP", groupId: group.id, changes: { volume } })
          }
        />
      </div>
      <EditorButton editor="row-select" onClick={open} aria-label={`Select ${group.name}`} />
    </div>
  );
}

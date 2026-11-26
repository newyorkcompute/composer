"use client";

import type { ComponentProps } from "react";
import {
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuShortcut,
} from "@/components/ui/menu";
import type { StoreAction, Track } from "@/lib/project";

export type TrackRowContextMenuProps = {
  track: Track;
  dispatch: (action: StoreAction) => void;
  onRename: () => void;
  finalFocus?: ComponentProps<typeof MenuContent>["finalFocus"];
};

export function TrackRowContextMenu({
  track,
  dispatch,
  onRename,
  finalFocus,
}: TrackRowContextMenuProps) {
  return (
    <MenuContent
      side="bottom"
      align="start"
      sideOffset={2}
      collisionPadding={8}
      finalFocus={finalFocus}
      className="min-w-48"
      aria-label={`${track.name} track actions`}
      onContextMenu={(event) => event.preventDefault()}
    >
      <MenuItem value="rename" className="py-1.5" onSelect={onRename}>
        Rename Track
      </MenuItem>
      <MenuItem
        value="toggle-mute"
        shortcut="m"
        className="py-1.5"
        onSelect={() =>
          dispatch({
            type: "SET_TRACK_MUTE",
            trackId: track.id,
            mute: !track.mute,
          })
        }
      >
        {track.mute ? "Unmute" : "Mute"}
      </MenuItem>
      <MenuItem
        value="toggle-solo"
        shortcut="s"
        className="py-1.5"
        onSelect={() =>
          dispatch({
            type: "SET_TRACK_SOLO",
            trackId: track.id,
            solo: !track.solo,
          })
        }
      >
        {track.solo ? "Unsolo" : "Solo"}
      </MenuItem>
      <MenuSeparator />
      <MenuItem
        value="delete"
        destructive
        aria-keyshortcuts="Delete Backspace"
        className="py-1.5"
        onSelect={() =>
          dispatch({ type: "REMOVE_TRACKS", trackIds: [track.id] })
        }
      >
        <span>Delete Track</span>
        <MenuShortcut>Delete / ⌫</MenuShortcut>
      </MenuItem>
    </MenuContent>
  );
}

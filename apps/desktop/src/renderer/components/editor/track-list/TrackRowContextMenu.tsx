"use client";

import type { ComponentProps } from "react";
import { Check, ChevronRight } from "lucide-react";
import {
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuShortcut,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
} from "@/components/ui/menu";
import {
  INSTRUMENT_CATEGORIES,
  INSTRUMENT_CATEGORY_LABELS,
  INSTRUMENTS,
  type InstrumentId,
} from "@composer/song/instruments";
import type { StoreAction, Track } from "@composer/song";

export type TrackRowContextMenuProps = {
  track: Track;
  dispatch: (action: StoreAction) => void;
  onRename: () => void;
  onCreateTrack?: (kind: "midi" | "audio") => void;
  onDuplicateTrack?: (includeContent: boolean) => void;
  onDeleteUnusedTracks?: () => void;
  unusedTrackCount?: number;
  finalFocus?: ComponentProps<typeof MenuContent>["finalFocus"];
};

export function TrackRowContextMenu({
  track,
  dispatch,
  onRename,
  onCreateTrack,
  onDuplicateTrack,
  onDeleteUnusedTracks,
  unusedTrackCount = 0,
  finalFocus,
}: TrackRowContextMenuProps) {
  const canReassign = track.kind === "midi" && !track.locked;

  return (
    <MenuContent
      side="bottom"
      align="start"
      sideOffset={2}
      collisionPadding={8}
      finalFocus={finalFocus}
      editor="track"
      aria-label={`${track.name} track actions`}
      onContextMenu={(event) => event.preventDefault()}
    >
      <MenuSub>
        <MenuSubTrigger disabled={!canReassign}>
          <span>Reassign Track</span>
          <ChevronRight className="editor-track-menu-chevron" aria-hidden />
        </MenuSubTrigger>
        {track.kind === "midi" ? (
          <MenuSubContent
            editor="track"
            aria-label={`Reassign ${track.name}`}
            onContextMenu={(event) => event.preventDefault()}
          >
            {INSTRUMENT_CATEGORIES.map((category) => (
              <MenuGroup key={category}>
                <MenuGroupLabel>{INSTRUMENT_CATEGORY_LABELS[category]}</MenuGroupLabel>
                {INSTRUMENTS.filter((instrument) => instrument.category === category).map(
                  (instrument) => (
                    <MenuItem
                      key={instrument.id}
                      value={`instrument-${instrument.id}`}
                      compact
                      disabled={track.locked}
                      ref={
                        track.instrumentId === instrument.id
                          ? (node: HTMLElement | null) => {
                              if (!node) return;
                              requestAnimationFrame(() => {
                                node.scrollIntoView({ block: "nearest" });
                              });
                            }
                          : undefined
                      }
                      onSelect={() => {
                        dispatch({
                          type: "SET_TRACK_INSTRUMENT",
                          trackId: track.id,
                          instrumentId: instrument.id as InstrumentId,
                        });
                      }}
                    >
                      <span className="editor-track-menu-check" aria-hidden>
                        {track.instrumentId === instrument.id ? (
                          <Check size={12} strokeWidth={2.5} />
                        ) : null}
                      </span>
                      {instrument.label}
                    </MenuItem>
                  ),
                )}
              </MenuGroup>
            ))}
          </MenuSubContent>
        ) : null}
      </MenuSub>
      <MenuSeparator />
      <MenuItem value="new-audio" compact onSelect={() => onCreateTrack?.("audio")}>
        New Audio Track
      </MenuItem>
      <MenuItem value="new-midi" compact onSelect={() => onCreateTrack?.("midi")}>
        New MIDI Track
      </MenuItem>
      <MenuItem
        value="duplicate-settings"
        compact
        onSelect={() => onDuplicateTrack?.(false)}
      >
        New Track with Duplicate Settings
      </MenuItem>
      <MenuItem
        value="duplicate-content"
        compact
        onSelect={() => onDuplicateTrack?.(true)}
      >
        New Track with Duplicate Settings and Content
      </MenuItem>
      <MenuSeparator />
      <MenuItem value="rename" compact onSelect={onRename}>
        Rename Track
      </MenuItem>
      <MenuItem
        value="delete"
        aria-keyshortcuts="Delete Backspace"
        compact
        onSelect={() =>
          dispatch({ type: "REMOVE_TRACKS", trackIds: [track.id] })
        }
      >
        <span>Delete Track</span>
        <MenuShortcut>Delete / ⌫</MenuShortcut>
      </MenuItem>
      <MenuItem
        value="delete-unused"
        compact
        disabled={unusedTrackCount === 0}
        onSelect={() => onDeleteUnusedTracks?.()}
      >
        Delete unused Tracks
      </MenuItem>
      <MenuSeparator />
      <MenuItem
        value="toggle-mute"
        shortcut="m"
        compact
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
        compact
        onSelect={() =>
          dispatch({
            type: "SET_CHANNEL_SOLO",
            channelId: track.id,
            solo: !track.solo,
          })
        }
      >
        {track.solo ? "Unsolo" : "Solo"}
      </MenuItem>
    </MenuContent>
  );
};

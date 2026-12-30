"use client";

import type { ComponentProps } from "react";
import { Check, ChevronRight } from "lucide-react";
import {
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuShortcut,
  MenuSub,
  MenuSubTrigger,
} from "@composer/ui/components/menu";
import { TrackMenuContent, TrackMenuSubContent } from "@/components/ui/editor-overlays";
import {
  INSTRUMENT_CATEGORIES,
  INSTRUMENT_CATEGORY_LABELS,
  INSTRUMENTS,
} from "@composer/song/instruments";
import { useTrackPlugins } from "@/hooks/useTrackPlugins";
import { sampleOnKeys, type MidiTrack, type StoreAction, type Track } from "@composer/song";
import { useTrackSampleLoader } from "@/hooks/useTrackSampleLoader";

/** Brings the current choice into view when the menu opens. */
function scrollIntoView(node: HTMLElement | null) {
  if (node) requestAnimationFrame(() => node.scrollIntoView({ block: "nearest" }));
}

function ReassignMenu({
  track,
  dispatch,
}: {
  track: MidiTrack;
  dispatch: (action: StoreAction) => void;
}) {
  const { options, choose } = useTrackPlugins(track, dispatch);
  const loadSample = useTrackSampleLoader();
  const sample = sampleOnKeys(track);
  const groups = [
    {
      label: "Your samples",
      items: [
        ...(sample
          ? [{ value: "own-sample", label: sample.name, isCurrent: true, onSelect: () => {} }]
          : []),
        {
          value: "load-sample",
          label: "Load a sample…",
          isCurrent: false,
          onSelect: () => loadSample({ trackId: track.id, pitch: null }, { kind: "dialog" }),
        },
      ],
    },
    {
      label: "Plugins",
      items: options.map(({ name, label }) => ({
        value: `plugin-${name}`,
        label,
        isCurrent: track.plugin?.name === name,
        onSelect: () => choose(name),
      })),
    },
    ...INSTRUMENT_CATEGORIES.map((category) => ({
      label: INSTRUMENT_CATEGORY_LABELS[category],
      items: INSTRUMENTS.filter((instrument) => instrument.category === category).map(
        ({ id, label }) => ({
          value: `instrument-${id}`,
          label,
          isCurrent: !track.plugin && !sample && track.instrumentId === id,
          onSelect: () =>
            dispatch({ type: "SET_TRACK_INSTRUMENT", trackId: track.id, instrumentId: id }),
        }),
      ),
    })),
  ].filter(({ items }) => items.length > 0);

  return (
    <TrackMenuSubContent
      aria-label={`Reassign ${track.name}`}
      onContextMenu={(event) => event.preventDefault()}
    >
      {groups.map(({ label, items }) => (
        <MenuGroup key={label}>
          <MenuGroupLabel>{label}</MenuGroupLabel>
          {items.map((item) => (
            <MenuItem
              key={item.value}
              value={item.value}
              compact
              disabled={track.locked}
              ref={item.isCurrent ? scrollIntoView : undefined}
              onSelect={item.onSelect}
            >
              <span className="editor-track-menu-check" aria-hidden>
                {item.isCurrent ? <Check size={12} strokeWidth={2.5} /> : null}
              </span>
              {item.label}
            </MenuItem>
          ))}
        </MenuGroup>
      ))}
    </TrackMenuSubContent>
  );
}

function OpenPluginItem({
  track,
  dispatch,
}: {
  track: MidiTrack;
  dispatch: (action: StoreAction) => void;
}) {
  const { openCurrent } = useTrackPlugins(track, dispatch);
  if (!openCurrent) return null;
  return (
    <MenuItem value="open-plugin" compact onSelect={openCurrent}>
      Open {track.plugin!.name}
    </MenuItem>
  );
}

export type TrackRowContextMenuProps = {
  track: Track;
  dispatch: (action: StoreAction) => void;
  onRename: () => void;
  onCreateTrack?: (kind: "midi" | "audio") => void;
  onDuplicateTrack?: (includeContent: boolean) => void;
  onBounceTrack?: () => void;
  onDeleteUnusedTracks?: () => void;
  unusedTrackCount?: number;
  finalFocus?: ComponentProps<typeof TrackMenuContent>["finalFocus"];
};

export function TrackRowContextMenu({
  track,
  dispatch,
  onRename,
  onCreateTrack,
  onDuplicateTrack,
  onBounceTrack,
  onDeleteUnusedTracks,
  unusedTrackCount = 0,
  finalFocus,
}: TrackRowContextMenuProps) {
  const canReassign = track.kind === "midi" && !track.locked;

  return (
    <TrackMenuContent
      side="bottom"
      align="start"
      sideOffset={2}
      collisionPadding={8}
      finalFocus={finalFocus}
      aria-label={`${track.name} track actions`}
      onContextMenu={(event) => event.preventDefault()}
    >
      {track.kind === "midi" ? <OpenPluginItem track={track} dispatch={dispatch} /> : null}
      <MenuSub>
        <MenuSubTrigger disabled={!canReassign}>
          <span>Reassign Track</span>
          <ChevronRight className="editor-track-menu-chevron" aria-hidden />
        </MenuSubTrigger>
        {track.kind === "midi" ? (
          <ReassignMenu track={track} dispatch={dispatch} />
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
      <MenuItem
        value="bounce"
        compact
        disabled={track.clips.length === 0}
        onSelect={onBounceTrack}
      >
        Bounce in Place
      </MenuItem>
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
            trackIds: [track.id],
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
            channelIds: [track.id],
            solo: !track.solo,
          })
        }
      >
        {track.solo ? "Unsolo" : "Solo"}
      </MenuItem>
    </TrackMenuContent>
  );
};

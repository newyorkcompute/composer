"use client";

import type { PointerEventHandler, ReactNode } from "react";
import { resolveTrackAccentColor } from "@/lib/editor/track-accent-color";
import { HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR } from "@/lib/editor/zoom";
import type { Track, TrackGroup } from "@composer/song";
import { cn } from "@composer/ui/lib/utils";

const zoomedPx = (px: number) => `calc(${px}px * var(${HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR}, 1))`;

/** The arrangement beside a group's header. While the group is folded it shows where its tracks play. */
export function GroupLane({
  group,
  tracks,
  isAudible,
  isSelected,
  trackRowHeight,
  onPointerDown,
  pixelsPerBeat,
  automationLane,
}: {
  group: TrackGroup;
  tracks: readonly Track[];
  isAudible: boolean;
  isSelected: boolean;
  trackRowHeight: number;
  onPointerDown: PointerEventHandler<HTMLDivElement>;
  pixelsPerBeat: number;
  /** The group's curves, while they are shown. */
  automationLane: ReactNode;
}) {
  return (
    <div
      className={cn(
        "editor-clip-row editor-group-lane",
        !isAudible && "is-inaudible",
        isSelected && "is-selected",
      )}
      style={{
        "--clip-row-height": `${trackRowHeight}px`,
        "--track-accent": resolveTrackAccentColor(group),
      }}
      role="group"
      onPointerDown={onPointerDown}
      aria-label={`${group.name} lane`}
      data-group-id={group.id}
    >
      {group.collapsed ? (
        tracks.map((track) => (
          <div key={track.id} className="editor-group-lane-track" aria-hidden>
            {track.clips.map((clip) => (
              <span
                key={clip.id}
                style={{
                  "--group-clip-left": zoomedPx(clip.startBeat * pixelsPerBeat),
                  "--group-clip-width": zoomedPx(clip.durationBeats * pixelsPerBeat),
                }}
              />
            ))}
          </div>
        ))
      ) : (
        <span className="editor-group-lane-count">
          {tracks.length} {tracks.length === 1 ? "track" : "tracks"}
        </span>
      )}
      {automationLane}
    </div>
  );
}

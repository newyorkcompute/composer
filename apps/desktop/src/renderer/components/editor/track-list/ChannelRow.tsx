"use client";

import type { ReactNode } from "react";
import { EditorButton, trackHeaderClassName } from "@/components/ui/editor-chrome";
import { getTrackRowDensity } from "@/lib/editor/track-list";
import type { TrackInserts } from "@composer/song/track-inserts";
import { RowDevicesButton } from "./RowButtons";
import { RowFader } from "./RowFader";

export type ChannelRowProps = {
  isSelected: boolean;
  trackRowHeight: number;
  onOpenDevices: (channelId: string) => void;
};

/** A row in the track list that isn't a track: a group, or a shared effect. */
export function ChannelRow({
  channel,
  label,
  accentColor,
  isAudible,
  beforeName,
  mixButtons,
  automationButton,
  onVolumeChange,
  isSelected,
  trackRowHeight,
  onOpenDevices,
}: ChannelRowProps & {
  channel: { id: string; name: string; volume: number; inserts: TrackInserts };
  label: string;
  accentColor: string;
  isAudible: boolean;
  beforeName?: ReactNode;
  mixButtons: ReactNode;
  automationButton?: ReactNode;
  onVolumeChange: (volume: number) => void;
}) {
  const open = () => onOpenDevices(channel.id);
  return (
    <div
      className={trackHeaderClassName({
        selected: isSelected,
        inaudible: !isAudible,
        density: getTrackRowDensity(trackRowHeight),
      })}
      style={{ "--track-row-height": `${trackRowHeight}px`, "--track-accent": accentColor }}
      role="group"
      aria-label={label}
    >
      <div className="editor-track-color-bar" aria-hidden />
      <div className="editor-track-identity">
        <div className="editor-track-name-row">
          {beforeName}
          <span className="editor-track-name" title={channel.name}>
            {channel.name}
          </span>
        </div>
      </div>
      <div className="editor-track-ms">{mixButtons}</div>
      <div className="editor-track-fx">
        {automationButton}
        <RowDevicesButton channel={channel} onOpen={open} />
      </div>
      <div className="editor-track-mix-controls">
        <RowFader channel={channel} onCommit={onVolumeChange} />
      </div>
      <EditorButton editor="row-select" onClick={open} aria-label={`Select ${channel.name}`} />
    </div>
  );
}

"use client";

import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { EditorButton } from "@/components/ui/editor-chrome";
import { Button } from "@composer/ui/components/button";
import { FaderScale } from "@composer/ui";
import { setActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import { mixerStrips, soloedChannelIds } from "@/lib/editor/mixer-strips";
import type { Project, StoreAction } from "@composer/song";
import { TRACK_VOLUME_MAX_DB } from "@composer/song/track-volume";
import { FADER_MIN_DB } from "../devices/ChannelFader";
import { PanelResizeSeparator } from "../PanelResizeSeparator";
import { ChannelStrip } from "./ChannelStrip";

/** Without the +6 at the top, which would run into the 0. */
const MARKS_DB = [0, -12, -24, -36, -48];

/** What each row of the strips is, written once for all of them. */
function RowLabels({ hasSends }: { hasSends: boolean }) {
  return (
    <div className="editor-mixer-labels" aria-hidden>
      <span>EQ</span>
      <span>Devices</span>
      <span>{hasSends ? "Sends" : null}</span>
      <span>Pan</span>
      <span>dB</span>
      <div className="editor-output">
        <FaderScale marks={MARKS_DB} min={FADER_MIN_DB} max={TRACK_VOLUME_MAX_DB} />
      </div>
    </div>
  );
}

/** All channels of the song side by side: the tracks, their groups, the shared effects and the whole mix. */
export function MixerPanel({
  project,
  selectedId,
  onSelectChannel,
  onOpenChannel,
  dispatch,
  viewTabs,
  onCollapsedChange,
  panelHeight,
  onPanelHeightPreview,
  onPanelHeightChange,
  panelHeightBounds,
}: {
  project: Project;
  selectedId: string | null;
  onSelectChannel: (channelId: string) => void;
  /** Shows the devices of a channel. */
  onOpenChannel: (channelId: string) => void;
  dispatch: (action: StoreAction) => void;
  viewTabs: ReactNode;
  onCollapsedChange: (collapsed: boolean) => void;
  panelHeight: number;
  onPanelHeightPreview: (height: number) => void;
  onPanelHeightChange: (height: number) => void;
  panelHeightBounds: { min: number; max: number; default: number };
}) {
  const soloed = soloedChannelIds(project);
  return (
    <div
      className="editor-piano-roll"
      role="region"
      aria-label="Mixer"
      onPointerDownCapture={() => setActiveEditingSurface("arrangement")}
      onKeyDown={(event) => {
        // Here these keys would delete the selected track or clip.
        if (event.key === "Delete" || event.key === "Backspace") event.stopPropagation();
      }}
    >
      <PanelResizeSeparator
        orientation="horizontal"
        value={panelHeight}
        min={panelHeightBounds.min}
        max={panelHeightBounds.max}
        defaultValue={panelHeightBounds.default}
        onChange={onPanelHeightPreview}
        onCommit={onPanelHeightChange}
        className="editor-resize-handle-piano"
        label="Resize mixer. Drag up to expand, down to shrink. Double-click to reset."
      />
      <div className="editor-piano-roll-header">
        <div className="flex min-w-0 items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="h-6 w-6 shrink-0"
            onClick={() => onCollapsedChange(true)}
            aria-label="Collapse mixer"
            title="Collapse mixer"
          >
            <ChevronDown size={14} />
          </Button>
          {viewTabs}
        </div>
        {soloed.length > 0 ? (
          <EditorButton
            editor="mixer-clear-solo"
            onClick={() => dispatch({ type: "SET_CHANNEL_SOLO", channelIds: soloed, solo: false })}
          >
            Clear solo
          </EditorButton>
        ) : null}
      </div>
      <div className="editor-mixer editor-scrollbar">
        <RowLabels hasSends={project.sharedEffects.length > 0} />
        {mixerStrips(project).map((strip) => (
          <ChannelStrip
            key={strip.channel.id}
            project={project}
            strip={strip}
            isSelected={strip.channel.id === selectedId}
            onSelect={() => onSelectChannel(strip.channel.id)}
            onOpenDevices={() => onOpenChannel(strip.channel.id)}
            dispatch={dispatch}
          />
        ))}
      </div>
    </div>
  );
}

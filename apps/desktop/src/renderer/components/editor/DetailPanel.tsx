"use client";

import type { ComponentProps } from "react";
import type { DetailView } from "@/lib/editor/detail-track";
import type { StoreAction, Track } from "@/lib/project";
import { AudioEditor } from "./AudioEditor";
import { DetailViewTabs } from "./devices/DetailViewTabs";
import { DevicesPanel } from "./devices/DevicesPanel";
import { PianoRoll } from "./PianoRoll";

type DetailPanelProps = Omit<ComponentProps<typeof AudioEditor>, "viewTabs" | "collapsed"> & {
  track: Track | null;
  view: DetailView;
  onViewChange: (view: DetailView) => void;
  dispatch: (action: StoreAction) => void;
};

/** The bottom panel: the selected track's devices, or the editor for its kind of clip. */
export function DetailPanel({
  track,
  view,
  onViewChange,
  dispatch,
  onCollapsedChange,
  panelHeight,
  onPanelHeightPreview,
  onPanelHeightChange,
  panelHeightBounds,
  ...audioEditorProps
}: DetailPanelProps) {
  const panelProps = {
    viewTabs: <DetailViewTabs view={view} onViewChange={onViewChange} />,
    onCollapsedChange,
    panelHeight,
    onPanelHeightPreview,
    onPanelHeightChange,
    panelHeightBounds,
  };
  if (view === "devices") {
    return <DevicesPanel {...panelProps} track={track} dispatch={dispatch} />;
  }
  if (track?.kind === "audio") {
    return <AudioEditor {...panelProps} {...audioEditorProps} collapsed={false} />;
  }
  return <PianoRoll {...panelProps} collapsed={false} />;
}

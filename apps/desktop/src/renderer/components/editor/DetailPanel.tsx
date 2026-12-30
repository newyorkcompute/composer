"use client";

import { useRef, type ComponentProps } from "react";
import type { DetailView } from "@/lib/editor/detail-track";
import type { DeviceChannel, Project, StoreAction, Track } from "@composer/song";
import { AudioEditor } from "./AudioEditor";
import { DetailViewTabs } from "./devices/DetailViewTabs";
import { DevicesPanel } from "./devices/DevicesPanel";
import { PianoRoll } from "./PianoRoll";

type DetailPanelProps = Omit<ComponentProps<typeof AudioEditor>, "viewTabs"> & {
  project: Project;
  track: Track | null;
  /** A group or the whole mix, when it is open instead of a track. It only has devices. */
  mixChannel: DeviceChannel | null;
  view: DetailView;
  onViewChange: (view: DetailView) => void;
  onEditGroup: (groupId: string) => void;
  dispatch: (action: StoreAction) => void;
};

/** The bottom panel: the devices of the selected track, group or mix, or the editor for its kind of clip. */
export function DetailPanel({
  project,
  track,
  mixChannel,
  view,
  onViewChange,
  onEditGroup,
  dispatch,
  onCollapsedChange,
  panelHeight,
  onPanelHeightPreview,
  onPanelHeightChange,
  panelHeightBounds,
  ...audioEditorProps
}: DetailPanelProps) {
  const tabsTakeFocusRef = useRef(false);
  const panelProps = {
    viewTabs: mixChannel ? null : (
      <DetailViewTabs view={view} onViewChange={onViewChange} takesFocusRef={tabsTakeFocusRef} />
    ),
    onCollapsedChange,
    panelHeight,
    onPanelHeightPreview,
    onPanelHeightChange,
    panelHeightBounds,
  };
  if (mixChannel || view === "devices") {
    return (
      <DevicesPanel
        {...panelProps}
        project={project}
        channel={mixChannel ?? track}
        onEditGroup={onEditGroup}
        dispatch={dispatch}
      />
    );
  }
  if (track?.kind === "audio") {
    return <AudioEditor {...panelProps} {...audioEditorProps} />;
  }
  return <PianoRoll {...panelProps} />;
}

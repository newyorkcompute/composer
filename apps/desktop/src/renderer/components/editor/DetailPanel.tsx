"use client";

import { useRef, type ComponentProps } from "react";
import { EditorChoices } from "@/components/ui/editor-chrome";
import { drumKitOfTrack } from "@/lib/editor/drum-steps";
import type { DetailView, DrumView } from "@/lib/editor/detail-track";
import type { DeviceChannel, Project, StoreAction, Track } from "@composer/song";
import { AudioEditor } from "./AudioEditor";
import { DetailViewTabs } from "./devices/DetailViewTabs";
import { DevicesPanel } from "./devices/DevicesPanel";
import { MixerPanel } from "./mixer/MixerPanel";
import { PianoRoll } from "./PianoRoll";
import { StepSequencer } from "./step-sequencer/StepSequencer";

const DRUM_VIEWS: readonly { value: DrumView; label: string }[] = [
  { value: "steps", label: "Steps" },
  { value: "notes", label: "Notes" },
];

type DetailPanelProps = Omit<ComponentProps<typeof AudioEditor>, "viewTabs"> & {
  project: Project;
  track: Track | null;
  /** A group or the whole mix, when it is open instead of a track. It only has devices. */
  mixChannel: DeviceChannel | null;
  view: DetailView;
  onViewChange: (view: DetailView) => void;
  drumView: DrumView;
  onDrumViewChange: (view: DrumView) => void;
  onEditGroup: (groupId: string) => void;
  onSelectChannel: (channelId: string) => void;
  onOpenChannel: (channelId: string) => void;
  dispatch: (action: StoreAction) => void;
};

/** The bottom panel: the mixer, the devices of the selected track, group or mix, or the editor for its kind of clip. */
export function DetailPanel({
  project,
  track,
  mixChannel,
  view,
  onViewChange,
  drumView,
  onDrumViewChange,
  onEditGroup,
  onSelectChannel,
  onOpenChannel,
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
    viewTabs: (
      <DetailViewTabs
        view={view}
        hasClips={!mixChannel}
        onViewChange={onViewChange}
        takesFocusRef={tabsTakeFocusRef}
      />
    ),
    onCollapsedChange,
    panelHeight,
    onPanelHeightPreview,
    onPanelHeightChange,
    panelHeightBounds,
  };
  if (view === "mixer") {
    return (
      <MixerPanel
        {...panelProps}
        project={project}
        selectedId={(mixChannel ?? track)?.id ?? null}
        onSelectChannel={onSelectChannel}
        onOpenChannel={onOpenChannel}
        dispatch={dispatch}
      />
    );
  }
  if (view === "devices") {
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
  if (!drumKitOfTrack(track)) return <PianoRoll {...panelProps} />;
  const ClipEditor = drumView === "steps" ? StepSequencer : PianoRoll;
  return (
    <ClipEditor
      {...panelProps}
      viewTabs={
        <>
          {panelProps.viewTabs}
          <EditorChoices
            editor="detail-tab"
            label="Drum editor"
            choices={DRUM_VIEWS}
            value={drumView}
            onValueChange={onDrumViewChange}
          />
        </>
      }
    />
  );
}

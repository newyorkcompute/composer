"use client";

import { barBeats, timeSignatureLabel } from "@composer/song/time-signature";
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ComponentProps } from "react";
import {
  Undo2,
  Redo2,
} from "lucide-react";
import { Toolbar, ToolbarButton } from "@ui-sdk/react/toolbar";
import { ProjectSettingsPopover } from "@/components/editor/ProjectSettingsPopover";
import { ConfirmAlertDialog } from "@composer/ui/components/alert-dialog";
import { EditorButton } from "@/components/ui/editor-chrome";
import { useArrangementSession } from "@/hooks/useArrangementSession";
import { getCredits, subscribeCredits } from "@/hooks/credits";
import { useProjectExport } from "@/hooks/useProjectExport";
import { useProjectContent, useProjectSelection, useProjectStoreMeta } from "@/hooks/useProjectStore";
import { usePlayback } from "@/hooks/usePlayback";
import { usePluginNotice } from "@/hooks/useTrackPlugins";
import { useTransportShortcuts } from "@/hooks/useTransportShortcuts";
import { projectWindowTitle } from "@/lib/editor/project-window-title";
import type { RecordingKind } from "@/lib/editor/record-apply";
import { cycleFocusRange } from "@/lib/editor/cycle-focus-range";
import { transportClock } from "@/lib/editor/transport-readout";
import { audioEngine } from "@/lib/audio/audio-engine";
import { compactScaleLabel, scaleLabel } from "@composer/song/scale-labels";
import { barsToBeats, type Bar, type TimeSignature } from "@composer/song";
import {
  TransportBounceProgress,
  TransportBrowserToggle,
  TransportButton,
  TransportChatButton,
  TransportExportMenu,
  TransportPlaybackCluster,
  TransportProjectStatus,
  TransportToolsCluster,
} from "./TransportBarSections";
import { PublishSongDialog } from "./PublishSongDialog";
import { UpdateButton } from "./UpdateButton";
import { ComposerLogo } from "@composer/ui/composer-logo";


interface TransportBarProps {
  composerOpen: boolean;
  onComposerToggle: () => void;
  browserOpen: boolean;
  onBrowserToggle: () => void;
  keyboardOpen: boolean;
  onKeyboardToggle: () => void;
  keyboardHasPads: boolean;
  onMixerToggle: () => void;
  recording: {
    isRecording: boolean;
    recordingKind: RecordingKind | null;
    toggleRecording: () => Promise<void>;
    stopRecordingIfActive: () => Promise<boolean>;
    canRecord: boolean;
  };
}

/** On its own, so that selecting something doesn't draw the whole bar again. */
function ExportMenu({
  lengthBars,
  ...menuProps
}: { lengthBars: Bar } & Omit<ComponentProps<typeof TransportExportMenu>, "selectedBars">) {
  const { barRange } = useProjectSelection().selection;
  const selectedBars =
    barRange && barRange.startBar < lengthBars
      ? { ...barRange, endBar: Math.min(barRange.endBar, lengthBars) }
      : null;
  return <TransportExportMenu {...menuProps} selectedBars={selectedBars} />;
}

function TransportReadout({
  tempo,
  projectKey,
  scaleLabelText,
  compactScaleLabelText,
  timeSignature,
  settingsOpen,
  onTempoClick,
  onSettingsOpenChange,
}: {
  tempo: number;
  projectKey: string;
  scaleLabelText: string;
  compactScaleLabelText: string;
  timeSignature: TimeSignature;
  settingsOpen: boolean;
  onTempoClick: () => void;
  onSettingsOpenChange: (open: boolean) => void;
}) {
  const clockRef = useRef<HTMLSpanElement>(null);
  const meter = timeSignatureLabel(timeSignature);

  useLayoutEffect(() => {
    const paintClock = (projectBeat: number) => {
      const clock = transportClock(projectBeat, tempo);
      if (clockRef.current && clockRef.current.textContent !== clock) {
        clockRef.current.textContent = clock;
      }
    };

    paintClock(audioEngine.getCurrentBeat());
    return audioEngine.subscribe((snapshot) => {
      paintClock(snapshot.currentBeat);
    });
  }, [tempo]);

  return (
    <div className="editor-transport-readout" aria-live="polite">
      <span className="editor-transport-readout-fixed font-mono text-sm tabular-nums">
        <span ref={clockRef}>{transportClock(audioEngine.getCurrentBeat(), tempo)}</span>
        <span className="editor-transport-readout-sep" aria-hidden>
          ·
        </span>
        <ToolbarButton
          render={<EditorButton editor="transport-tempo" />}
          onClick={onTempoClick}
          aria-label={`Tempo ${tempo} BPM. Open project settings`}
        >
          {tempo} BPM
        </ToolbarButton>
        <span className="editor-transport-readout-sep" aria-hidden>
          ·
        </span>
        <ToolbarButton
          render={<EditorButton editor="transport-tempo" />}
          onClick={onTempoClick}
          aria-label={`Time signature ${meter}. Open project settings`}
        >
          {meter}
        </ToolbarButton>
      </span>
      <span className="editor-transport-readout-key">
        <span className="editor-transport-readout-sep" aria-hidden>
          ·
        </span>
        <ProjectSettingsPopover
          open={settingsOpen}
          onOpenChange={onSettingsOpenChange}
          trigger={
            <ToolbarButton
              render={<EditorButton editor="transport-key" />}
              title={compactScaleLabelText}
              aria-label={`Key ${projectKey} ${scaleLabelText}. Open project settings`}
            >
              {compactScaleLabelText}
            </ToolbarButton>
          }
        />
      </span>
    </div>
  );
}

export function TransportBar({
  composerOpen,
  onComposerToggle,
  browserOpen,
  onBrowserToggle,
  recording,
  keyboardOpen,
  onKeyboardToggle,
  keyboardHasPads,
  onMixerToggle,
}: TransportBarProps) {
  const { project, dispatch, canUndo, canRedo } = useProjectContent();
  const { needsSaving, autosaveError, projectGeneration } = useProjectStoreMeta();
  const { isPlaying, toggle, seek } = usePlayback();
  const {
    isRecording,
    recordingKind,
    toggleRecording,
    stopRecordingIfActive,
    canRecord,
  } = recording;
  const { cycleEnabled, toggleCycle, setCycleRange, setCycleEnabled } = useArrangementSession();
  const {
    exportSong,
    exportStems,
    exportMidi,
    publishSong,
    cancelBounce,
    isBouncing,
    canExportMidi,
    bounceProgressText,
    exportConfirmController,
  } = useProjectExport();
  const [metronomeEnabled, setMetronomeEnabled] = useState(() =>
    audioEngine.isMetronomeEnabled(),
  );
  const canPublish = useSyncExternalStore(subscribeCredits, getCredits)?.songs === true;
  const [publishOpen, setPublishOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const beatsPerBar = barBeats(project.timeSignature);
  const projectEndBeat = barsToBeats(project.lengthBars, project.timeSignature);

  const handleTransportToggle = () => {
    if (isRecording) {
      void stopRecordingIfActive();
      return;
    }
    toggle();
  };
  const handleRecordToggle = () => {
    if (isRecording || canRecord) void toggleRecording();
  };
  const handleCycleToggle = () => {
    const playheadBeat = audioEngine.getCurrentBeat();
    toggleCycle({
      playheadBeat,
      beatsPerBar,
      projectEndBeat,
      focusRange: cycleFocusRange(project, playheadBeat),
    });
  };
  const cycleSelection = () => {
    const range = cycleFocusRange(project, audioEngine.getCurrentBeat());
    if (!range) return;
    setCycleRange(range);
    setCycleEnabled(true);
  };
  const handleMetronomeToggle = () => {
    audioEngine.setMetronomeEnabled(!metronomeEnabled);
    setMetronomeEnabled(!metronomeEnabled);
  };
  const unlessRecording = (action: () => void) => () => {
    if (!isRecording) action();
  };
  useTransportShortcuts({
    "toggle-playback": handleTransportToggle,
    "go-to-start": () => seek(0),
    record: handleRecordToggle,
    "toggle-cycle": unlessRecording(handleCycleToggle),
    "cycle-selection": unlessRecording(cycleSelection),
    "toggle-metronome": handleMetronomeToggle,
    "toggle-mixer": onMixerToggle,
  });

  usePluginNotice();

  return (
    <header className="contents">
      <h1 className="sr-only">{projectWindowTitle(project.name)}</h1>
      <Toolbar className="editor-transport" aria-label="Transport controls">
        <div className="editor-transport-start">
          <TransportBrowserToggle
            browserOpen={browserOpen}
            onBrowserToggle={onBrowserToggle}
          />
          <ComposerLogo isPlaying={isPlaying} className="size-6 shrink-0" />
          <span className="editor-transport-project" title={project.name}>
            {project.name}
          </span>
          <TransportProjectStatus
            needsSaving={needsSaving}
            autosaveError={autosaveError}
          />
          <div className="flex shrink-0 items-center gap-1">
            <TransportButton
              label="Undo"
              tooltip="Undo"
              icon={<Undo2 size={16} />}
              disabled={!canUndo}
              onClick={() => dispatch({ type: "UNDO" })}
            />
            <TransportButton
              label="Redo"
              tooltip="Redo"
              icon={<Redo2 size={16} />}
              disabled={!canRedo}
              onClick={() => dispatch({ type: "REDO" })}
            />
            <ExportMenu
              lengthBars={project.lengthBars}
              disabled={isBouncing}
              canExportMidi={canExportMidi}
              onExportSong={(format, bars) => void exportSong(format, bars)}
              onExportMidi={(bars) => void exportMidi(bars)}
              onExportStems={(bars) => void exportStems(bars)}
              onPublishSong={canPublish ? () => setPublishOpen(true) : undefined}
            />
          </div>
        </div>

        <div className="editor-transport-center">
          <TransportPlaybackCluster
            isRecording={isRecording}
            showsInputLevel={recordingKind === "audio"}
            canRecord={canRecord}
            isPlaying={isPlaying}
            isBouncing={isBouncing}
            cycleEnabled={cycleEnabled}
            onToggleRecording={handleRecordToggle}
            onTransportToggle={handleTransportToggle}
            onToggleCycle={handleCycleToggle}
          />
          <TransportReadout
            tempo={project.tempo}
            projectKey={project.key}
            scaleLabelText={scaleLabel(project.scale)}
            compactScaleLabelText={compactScaleLabel(project.key, project.scale)}
            timeSignature={project.timeSignature}
            settingsOpen={settingsOpen}
            onTempoClick={() => setSettingsOpen(true)}
            onSettingsOpenChange={setSettingsOpen}
          />
          <TransportToolsCluster
            isRecording={isRecording}
            isBouncing={isBouncing}
            metronomeEnabled={metronomeEnabled}
            onToggleMetronome={handleMetronomeToggle}
            keyboardOpen={keyboardOpen}
            onKeyboardToggle={onKeyboardToggle}
            keyboardHasPads={keyboardHasPads}
          />
        </div>

        <div className="editor-transport-end">
          <UpdateButton />
          {isBouncing && (
            <TransportBounceProgress
              bounceProgressText={bounceProgressText}
              onCancel={cancelBounce}
            />
          )}
          <TransportChatButton chatOpen={composerOpen} onChatToggle={onComposerToggle} />
        </div>
        <ConfirmAlertDialog controller={exportConfirmController} />
        {canPublish && (
          <PublishSongDialog
            // Another song starts with an empty form.
            key={projectGeneration}
            project={project}
            open={publishOpen}
            onOpenChange={setPublishOpen}
            onPublish={publishSong}
          />
        )}
      </Toolbar>
    </header>
  );
}

"use client";

import { barBeats, timeSignatureLabel } from "@composer/song/time-signature";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Undo2,
  Redo2,
  CheckCircle2,
  CircleAlert,
} from "lucide-react";
import { ProjectSettingsPopover } from "@/components/editor/ProjectSettingsPopover";
import { ConfirmAlertDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { EditorButton } from "@/components/ui/editor-chrome";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useArrangementSession } from "@/hooks/useArrangementSession";
import { useProjectExport, type ExportNotice } from "@/hooks/useProjectExport";
import { type RecordingNotice } from "@/hooks/useRecording";
import { useProjectContent, useProjectStoreMeta } from "@/hooks/useProjectStore";
import { usePlayback } from "@/hooks/usePlayback";
import { usePluginNotice } from "@/hooks/useTrackPlugins";
import { useSpaceTransportShortcut } from "@/hooks/useSpaceTransportShortcut";
import { projectWindowTitle } from "@/lib/editor/project-window-title";
import type { RecordingKind } from "@/lib/editor/record-apply";
import { cycleFocusRange } from "@/lib/editor/cycle-focus-range";
import { transportBeatDigits } from "@/lib/editor/transport-readout";
import { audioEngine } from "@/lib/audio/audio-engine";
import { compactScaleLabel, scaleLabel } from "@composer/song/scale-labels";
import { barsToBeats, type TimeSignature } from "@composer/song";
import {
  TransportBounceProgress,
  TransportBrowserToggle,
  TransportEndControls,
  TransportPlaybackCluster,
  TransportProjectStatus,
} from "./TransportBarSections";

import { shouldAutoApplyAudio } from "@composer/song/preview-apply";

interface TransportBarProps {
  composerOpen: boolean;
  onComposerToggle: () => void;
  browserOpen: boolean;
  onBrowserToggle: () => void;
  keyboardOpen: boolean;
  onKeyboardToggle: () => void;
  recording: {
    isRecording: boolean;
    recordingKind: RecordingKind | null;
    toggleRecording: () => Promise<void>;
    stopRecordingIfActive: () => Promise<boolean>;
    recordingNotice: RecordingNotice | null;
    canRecord: boolean;
  };
}

function TransportBeatReadout({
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
  const barRef = useRef<HTMLSpanElement>(null);
  const beatRef = useRef<HTMLSpanElement>(null);
  const lastDigitsRef = useRef<{ bar: string; beat: string } | null>(null);
  const meter = timeSignatureLabel(timeSignature);
  const initialDigits = transportBeatDigits(audioEngine.getCurrentBeat(), timeSignature);

  useLayoutEffect(() => {
    const paintBeat = (projectBeat: number) => {
      const digits = transportBeatDigits(projectBeat, timeSignature);
      const last = lastDigitsRef.current;
      if (last?.bar === digits.bar && last?.beat === digits.beat) return;
      lastDigitsRef.current = digits;
      if (barRef.current) barRef.current.textContent = digits.bar;
      if (beatRef.current) beatRef.current.textContent = digits.beat;
    };

    paintBeat(audioEngine.getCurrentBeat());
    return audioEngine.subscribe((snapshot) => {
      paintBeat(snapshot.currentBeat);
    });
  }, [timeSignature]);

  return (
    <div className="editor-transport-readout" aria-live="polite">
      <span className="editor-transport-readout-fixed font-mono text-sm tabular-nums">
        <span ref={barRef}>{initialDigits.bar}</span>
        <span className="text-muted-foreground">
          :<span ref={beatRef}>{initialDigits.beat}</span>
        </span>
        <span className="editor-transport-readout-sep" aria-hidden>
          ·
        </span>
        <EditorButton
          editor="transport-tempo"
          onClick={onTempoClick}
          aria-label={`Tempo ${tempo} BPM. Open project settings`}
        >
          {tempo} BPM
        </EditorButton>
        <span className="editor-transport-readout-sep" aria-hidden>
          ·
        </span>
        <EditorButton
          editor="transport-tempo"
          onClick={onTempoClick}
          aria-label={`Time signature ${meter}. Open project settings`}
        >
          {meter}
        </EditorButton>
      </span>
      <span className="editor-transport-readout-key">
        <span className="editor-transport-readout-sep" aria-hidden>
          ·
        </span>
        <ProjectSettingsPopover
          open={settingsOpen}
          onOpenChange={onSettingsOpenChange}
          trigger={
            <EditorButton
              editor="transport-key"
              title={compactScaleLabelText}
              aria-label={`Key ${projectKey} ${scaleLabelText}. Open project settings`}
            >
              {compactScaleLabelText}
            </EditorButton>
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
}: TransportBarProps) {
  const { store, project, dispatch, canUndo, canRedo } = useProjectContent();
  const { isContentDirty, isPreviewActive } = useProjectStoreMeta();
  const { isPlaying, toggle } = usePlayback();
  const {
    isRecording,
    recordingKind,
    toggleRecording,
    stopRecordingIfActive,
    recordingNotice,
    canRecord,
  } = recording;
  const { cycleEnabled, toggleCycle } = useArrangementSession();
  const {
    exportWav,
    exportStems,
    exportMidi,
    cancelBounce,
    exportNotice,
    isBouncing,
    canExportMidi,
    bounceProgressText,
    exportConfirmController,
  } = useProjectExport();
  const [metronomeEnabled, setMetronomeEnabled] = useState(() =>
    audioEngine.isMetronomeEnabled(),
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const beatsPerBar = barBeats(project.timeSignature);
  const projectEndBeat = barsToBeats(project.lengthBars, project.timeSignature);

  const handleTransportToggle = () => {
    if (isRecording) {
      void stopRecordingIfActive();
      return;
    }
    toggle();
  };
  useSpaceTransportShortcut(handleTransportToggle);

  const pluginNotice = usePluginNotice();
  const transportNotice: RecordingNotice | ExportNotice | null =
    recordingNotice ?? exportNotice ?? pluginNotice;

  return (
    <header className="contents">
      <h1 className="sr-only">{projectWindowTitle(project.name)}</h1>
      <div className="editor-transport" role="toolbar" aria-label="Transport controls">
        <div className="editor-transport-start">
          <TransportBrowserToggle
            browserOpen={browserOpen}
            onBrowserToggle={onBrowserToggle}
          />
          <span className="editor-transport-project" title={project.name}>
            {project.name}
          </span>
          <div className="flex shrink-0 items-center gap-1">
            <span className="editor-transport-disc">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => dispatch({ type: "UNDO" })}
                      disabled={!canUndo}
                      focusableWhenDisabled
                      aria-label="Undo"
                    />
                  }
                >
                  <Undo2 size={16} />
                </TooltipTrigger>
                <TooltipContent>Undo</TooltipContent>
              </Tooltip>
            </span>
            <span className="editor-transport-disc">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => dispatch({ type: "REDO" })}
                      disabled={!canRedo}
                      focusableWhenDisabled
                      aria-label="Redo"
                    />
                  }
                >
                  <Redo2 size={16} />
                </TooltipTrigger>
                <TooltipContent>Redo</TooltipContent>
              </Tooltip>
            </span>
          </div>
          <TransportProjectStatus
            isPreviewActive={isPreviewActive && !shouldAutoApplyAudio(store)}
            isContentDirty={isContentDirty}
          />
        </div>

        <div className="editor-transport-center">
          <TransportPlaybackCluster
            isRecording={isRecording}
            showsInputLevel={recordingKind === "audio"}
            canRecord={canRecord}
            isPlaying={isPlaying}
            isBouncing={isBouncing}
            cycleEnabled={cycleEnabled}
            beatsPerBar={beatsPerBar}
            projectEndBeat={projectEndBeat}
            onToggleRecording={() => void toggleRecording()}
            onTransportToggle={handleTransportToggle}
            onToggleCycle={(context) =>
              toggleCycle({
                ...context,
                focusRange: cycleFocusRange(project, context.playheadBeat),
              })
            }
            metronomeEnabled={metronomeEnabled}
            onMetronomeEnabledChange={(enabled) => {
              audioEngine.setMetronomeEnabled(enabled);
              setMetronomeEnabled(enabled);
            }}
            keyboardOpen={keyboardOpen}
            onKeyboardToggle={onKeyboardToggle}
          />
          <TransportBeatReadout
            tempo={project.tempo}
            projectKey={project.key}
            scaleLabelText={scaleLabel(project.scale)}
            compactScaleLabelText={compactScaleLabel(project.key, project.scale)}
            timeSignature={project.timeSignature}
            settingsOpen={settingsOpen}
            onTempoClick={() => setSettingsOpen(true)}
            onSettingsOpenChange={setSettingsOpen}
          />
        </div>

        <div className="editor-transport-end">
          {isBouncing ? (
            <TransportBounceProgress
              bounceProgressText={bounceProgressText}
              onCancel={cancelBounce}
            />
          ) : (
            <TransportEndControls
              exportOpen={exportOpen}
              onExportOpenChange={setExportOpen}
              canExportMidi={canExportMidi}
              onExportWav={() => {
                setExportOpen(false);
                void exportWav();
              }}
              onExportMidi={() => {
                setExportOpen(false);
                void exportMidi();
              }}
              onExportStems={() => {
                setExportOpen(false);
                void exportStems();
              }}
              composerOpen={composerOpen}
              onComposerToggle={onComposerToggle}
            />
          )}
        </div>
        {transportNotice
          ? createPortal(
              <div
                className="fixed right-4 bottom-4 z-50 flex max-w-sm items-center gap-2 rounded-md border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md"
                role={transportNotice.kind === "error" ? "alert" : "status"}
                aria-live={transportNotice.kind === "error" ? "assertive" : "polite"}
              >
                {transportNotice.kind === "success" ? (
                  <CheckCircle2 size={16} className="shrink-0 text-success" />
                ) : (
                  <CircleAlert size={16} className="shrink-0 text-destructive" />
                )}
                <span>{transportNotice.message}</span>
              </div>,
              document.body,
            )
          : null}
        <ConfirmAlertDialog controller={exportConfirmController} />
      </div>
    </header>
  );
}

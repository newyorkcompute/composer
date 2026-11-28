"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Undo2,
  Redo2,
  CheckCircle2,
  CircleAlert,
} from "lucide-react";
import { ComposerLogo } from "@/components/brand/ComposerLogo";
import { ProjectSettingsPopover } from "@/components/editor/ProjectSettingsPopover";
import { ConfirmAlertDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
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
import { formatTimeSignatureLabel } from "@/lib/editor/tempo-meter-lane-edit";
import {
  transportBeatDigitsFromMeterMap,
  transportTimeSignatureAtBeat,
} from "@/lib/editor/transport-readout";
import type { MeterMap, TempoMap } from "@composer/desktop/shared/tempo-meter-map";
import { tempoAtBeat } from "@composer/desktop/shared/tempo-meter-map";
import { playbackEngine } from "@/lib/audio/playback-engine";
import { compactScaleLabel, scaleLabel } from "@/lib/music/scale-labels";
import { barsToBeats } from "@/lib/project";
import {
  TransportBounceProgress,
  TransportEndControls,
  TransportPlaybackCluster,
  TransportProjectStatus,
} from "./TransportBarSections";

interface TransportBarProps {
  composerOpen: boolean;
  onComposerToggle: () => void;
  recording: {
    isRecording: boolean;
    toggleRecording: () => Promise<void>;
    stopRecordingIfActive: () => Promise<boolean>;
    recordingNotice: RecordingNotice | null;
    canRecord: boolean;
  };
}

function TransportBeatReadout({
  tempoMap,
  meterMap,
  projectKey,
  scaleLabelText,
  compactScaleLabelText,
  settingsOpen,
  onTempoClick,
  onSettingsOpenChange,
}: {
  tempoMap: TempoMap;
  meterMap: MeterMap;
  projectKey: string;
  scaleLabelText: string;
  compactScaleLabelText: string;
  settingsOpen: boolean;
  onTempoClick: () => void;
  onSettingsOpenChange: (open: boolean) => void;
}) {
  const barRef = useRef<HTMLSpanElement>(null);
  const beatRef = useRef<HTMLSpanElement>(null);
  const tempoRef = useRef<HTMLSpanElement>(null);
  const meterRef = useRef<HTMLSpanElement>(null);
  const lastPaintRef = useRef<{
    bar: string;
    beat: string;
    tempo: number;
    meter: string;
  } | null>(null);
  const initialBeat = playbackEngine.getCurrentBeat();
  const initialDigits = transportBeatDigitsFromMeterMap(initialBeat, meterMap);
  const initialTempo = tempoAtBeat(tempoMap, initialBeat);
  const initialMeter = formatTimeSignatureLabel(
    transportTimeSignatureAtBeat(initialBeat, meterMap),
  );

  useLayoutEffect(() => {
    const paintBeat = (projectBeat: number) => {
      const digits = transportBeatDigitsFromMeterMap(projectBeat, meterMap);
      const bpm = tempoAtBeat(tempoMap, projectBeat);
      const meter = formatTimeSignatureLabel(
        transportTimeSignatureAtBeat(projectBeat, meterMap),
      );
      const last = lastPaintRef.current;
      if (
        last?.bar === digits.bar &&
        last?.beat === digits.beat &&
        last?.tempo === bpm &&
        last?.meter === meter
      ) {
        return;
      }
      lastPaintRef.current = { ...digits, tempo: bpm, meter };
      if (barRef.current) barRef.current.textContent = digits.bar;
      if (beatRef.current) beatRef.current.textContent = digits.beat;
      if (tempoRef.current) tempoRef.current.textContent = `${bpm} BPM`;
      if (meterRef.current) meterRef.current.textContent = meter;
    };

    paintBeat(playbackEngine.getCurrentBeat());
    return playbackEngine.subscribe((snapshot) => {
      paintBeat(snapshot.currentBeat);
    });
  }, [meterMap, tempoMap]);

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
        <button
          type="button"
          className="text-muted-foreground hover:text-foreground transition-colors"
          onClick={onTempoClick}
          aria-label={`Tempo ${initialTempo} BPM. Open project settings`}
        >
          <span ref={tempoRef}>{initialTempo} BPM</span>
        </button>
        <span className="editor-transport-readout-sep" aria-hidden>
          ·
        </span>
        <button
          type="button"
          className="text-muted-foreground hover:text-foreground transition-colors"
          onClick={onTempoClick}
          aria-label={`Time signature ${initialMeter}. Open project settings`}
        >
          <span ref={meterRef}>{initialMeter}</span>
        </button>
      </span>
      <span className="editor-transport-readout-key">
        <span className="editor-transport-readout-sep" aria-hidden>
          ·
        </span>
        <ProjectSettingsPopover
          open={settingsOpen}
          onOpenChange={onSettingsOpenChange}
          trigger={
            <button
              type="button"
              className="editor-transport-readout-key-label text-muted-foreground hover:text-foreground transition-colors"
              title={compactScaleLabelText}
              aria-label={`Key ${projectKey} ${scaleLabelText}. Open project settings`}
            >
              {compactScaleLabelText}
            </button>
          }
        />
      </span>
    </div>
  );
}

export function TransportBar({ composerOpen, onComposerToggle, recording }: TransportBarProps) {
  const { project, dispatch, canUndo, canRedo } = useProjectContent();
  const { isContentDirty, isPreviewActive } = useProjectStoreMeta();
  const { isPlaying, play, stop } = usePlayback();
  const {
    isRecording,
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
    playbackEngine.isMetronomeEnabled(),
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [draftMasterVolume, setDraftMasterVolume] = useState(project.masterVolume);
  const isDraggingMasterRef = useRef(false);
  const { beatsPerBar } = project.timeSignature;
  const projectEndBeat = barsToBeats(project.lengthBars, project.timeSignature);

  useEffect(() => {
    if (isDraggingMasterRef.current) return;
    setDraftMasterVolume(project.masterVolume);
  }, [project.masterVolume]);

  const beginMasterDrag = () => {
    isDraggingMasterRef.current = true;
    setDraftMasterVolume(project.masterVolume);
  };

  const cancelMasterDrag = () => {
    isDraggingMasterRef.current = false;
    setDraftMasterVolume(project.masterVolume);
  };

  const commitMasterVolume = ([volume]: number[]) => {
    isDraggingMasterRef.current = false;
    setDraftMasterVolume(volume);
    dispatch({ type: "SET_MASTER_VOLUME", volume });
  };

  const handleTransportToggle = () => {
    if (isRecording) {
      void stopRecordingIfActive();
      return;
    }
    if (isPlaying) {
      stop();
      return;
    }
    void play();
  };

  const transportNotice: RecordingNotice | ExportNotice | null =
    recordingNotice ?? exportNotice;

  return (
    <header className="editor-transport" role="toolbar" aria-label="Transport controls">
      <div className="editor-transport-start">
        <div className="editor-transport-brand">
          <ComposerLogo size={18} className="shrink-0" label="Composer" />
        </div>
        <TransportPlaybackCluster
          isRecording={isRecording}
          canRecord={canRecord}
          isPlaying={isPlaying}
          isBouncing={isBouncing}
          cycleEnabled={cycleEnabled}
          beatsPerBar={beatsPerBar}
          projectEndBeat={projectEndBeat}
          onToggleRecording={() => void toggleRecording()}
          onTransportToggle={handleTransportToggle}
          onToggleCycle={toggleCycle}
          metronomeEnabled={metronomeEnabled}
          onMetronomeEnabledChange={(enabled) => {
            playbackEngine.setMetronomeEnabled(enabled);
            setMetronomeEnabled(enabled);
          }}
        />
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
        <TransportBeatReadout
          tempoMap={project.tempoMap}
          meterMap={project.meterMap}
          projectKey={project.key}
          scaleLabelText={scaleLabel(project.scale)}
          compactScaleLabelText={compactScaleLabel(project.key, project.scale)}
          settingsOpen={settingsOpen}
          onTempoClick={() => setSettingsOpen(true)}
          onSettingsOpenChange={setSettingsOpen}
        />
      </div>

      <TransportProjectStatus
        isPreviewActive={isPreviewActive}
        isContentDirty={isContentDirty}
      />

      <div className="editor-transport-end">
        {isBouncing ? (
          <TransportBounceProgress
            bounceProgressText={bounceProgressText}
            onCancel={cancelBounce}
          />
        ) : (
          <TransportEndControls
            draftMasterVolume={draftMasterVolume}
            onDraftMasterVolumeChange={setDraftMasterVolume}
            onCommitMasterVolume={commitMasterVolume}
            onBeginMasterDrag={beginMasterDrag}
            onCancelMasterDrag={cancelMasterDrag}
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
    </header>
  );
}

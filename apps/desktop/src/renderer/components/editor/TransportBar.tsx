"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Play,
  Square,
  Repeat,
  Undo2,
  Redo2,
  CheckCircle2,
  CircleAlert,
} from "lucide-react";
import { ComposerLogo } from "@/components/brand/ComposerLogo";
import { ProjectSettingsPopover } from "@/components/editor/ProjectSettingsPopover";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useArrangementSession } from "@/hooks/useArrangementSession";
import { useProjectExport } from "@/hooks/useProjectExport";
import { useProjectContent, useProjectStoreMeta } from "@/hooks/useProjectStore";
import { usePlayback } from "@/hooks/usePlayback";
import { transportBeatDigits } from "@/lib/editor/transport-readout";
import { playbackEngine } from "@/lib/audio/playback-engine";
import { compactScaleLabel, scaleLabel } from "@/lib/music/scale-labels";
import { barsToBeats } from "@/lib/project";
import {
  TransportBounceProgress,
  TransportEndControls,
  TransportProjectStatus,
} from "./TransportBarSections";

interface TransportBarProps {
  composerOpen: boolean;
  onComposerToggle: () => void;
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
  timeSignature: { beatsPerBar: number; beatUnit: number };
  settingsOpen: boolean;
  onTempoClick: () => void;
  onSettingsOpenChange: (open: boolean) => void;
}) {
  const barRef = useRef<HTMLSpanElement>(null);
  const beatRef = useRef<HTMLSpanElement>(null);
  const lastDigitsRef = useRef<{ bar: string; beat: string } | null>(null);
  const initialDigits = transportBeatDigits(playbackEngine.getCurrentBeat(), timeSignature);

  useLayoutEffect(() => {
    const paintBeat = (projectBeat: number) => {
      const digits = transportBeatDigits(projectBeat, timeSignature);
      const last = lastDigitsRef.current;
      if (last?.bar === digits.bar && last?.beat === digits.beat) return;
      lastDigitsRef.current = digits;
      if (barRef.current) barRef.current.textContent = digits.bar;
      if (beatRef.current) beatRef.current.textContent = digits.beat;
    };

    paintBeat(playbackEngine.getCurrentBeat());
    return playbackEngine.subscribe((snapshot) => {
      paintBeat(snapshot.currentBeat);
    });
  }, [timeSignature]);

  return (
    <div className="editor-transport-readout" aria-live="polite">
      <span className="font-mono text-sm tabular-nums whitespace-nowrap">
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
          aria-label={`Tempo ${tempo} BPM. Open project settings`}
        >
          {tempo} BPM
        </button>
        <span className="editor-transport-readout-sep" aria-hidden>
          ·
        </span>
        <ProjectSettingsPopover
          open={settingsOpen}
          onOpenChange={onSettingsOpenChange}
          trigger={
            <button
              type="button"
              className="text-muted-foreground hover:text-foreground transition-colors"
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

export function TransportBar({ composerOpen, onComposerToggle }: TransportBarProps) {
  const { project, dispatch, canUndo, canRedo } = useProjectContent();
  const { isContentDirty, isPreviewActive } = useProjectStoreMeta();
  const { isPlaying, play, stop } = usePlayback();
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
  } = useProjectExport();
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

  return (
    <header className="editor-transport" role="toolbar" aria-label="Transport controls">
      <div className="editor-transport-start">
        <div className="editor-transport-brand" aria-label="Composer">
          <ComposerLogo size={18} className="shrink-0" />
        </div>
        <div className="editor-transport-playback-cluster">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon-sm"
                onClick={isPlaying ? stop : play}
                aria-label={isPlaying ? "Stop" : "Play"}
                disabled={isBouncing}
              >
                {isPlaying ? <Square size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{isPlaying ? "Stop (Space)" : "Play (Space)"}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon-sm"
                variant={cycleEnabled ? "default" : "ghost"}
                onClick={() =>
                  toggleCycle({
                    playheadBeat: playbackEngine.getCurrentBeat(),
                    beatsPerBar,
                    projectEndBeat,
                  })
                }
                aria-label={cycleEnabled ? "Disable cycle" : "Enable cycle"}
                aria-pressed={cycleEnabled}
                disabled={isBouncing}
              >
                <Repeat size={16} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {cycleEnabled ? "Disable cycle playback" : "Enable cycle playback"}
            </TooltipContent>
          </Tooltip>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                onClick={() => dispatch({ type: "UNDO" })}
                disabled={!canUndo}
                aria-label="Undo"
              >
                <Undo2 size={16} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Undo</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                onClick={() => dispatch({ type: "REDO" })}
                disabled={!canRedo}
                aria-label="Redo"
              >
                <Redo2 size={16} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Redo</TooltipContent>
          </Tooltip>
        </div>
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

      <TransportProjectStatus
        projectName={project.name}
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
      {exportNotice
        ? createPortal(
            <div
              className="fixed right-4 bottom-4 z-50 flex max-w-sm items-center gap-2 rounded-md border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md"
              role={exportNotice.kind === "error" ? "alert" : "status"}
              aria-live={exportNotice.kind === "error" ? "assertive" : "polite"}
            >
              {exportNotice.kind === "success" ? (
                <CheckCircle2 size={16} className="shrink-0 text-emerald-500" />
              ) : (
                <CircleAlert size={16} className="shrink-0 text-destructive" />
              )}
              <span>{exportNotice.message}</span>
            </div>,
            document.body,
          )
        : null}
    </header>
  );
}

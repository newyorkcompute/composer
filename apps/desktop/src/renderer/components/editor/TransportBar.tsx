"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Play,
  Square,
  Repeat,
  Undo2,
  Redo2,
  Download,
  ChevronDown,
  CheckCircle2,
  CircleAlert,
  LoaderCircle,
  PanelRightClose,
  PanelRightOpen,
} from "lucide-react";
import { ComposerLogo } from "@/components/brand/ComposerLogo";
import { ProjectSettingsPopover } from "@/components/editor/ProjectSettingsPopover";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useArrangementSession } from "@/hooks/useArrangementSession";
import { useProjectStore } from "@/hooks/useProjectStore";
import { usePlayback } from "@/hooks/usePlayback";
import { transportBeatDigits } from "@/lib/editor/transport-readout";
import {
  BounceCancelledError,
  bounceProjectStemsToWav,
  bounceProjectToWav,
  type BounceProgress,
} from "@/lib/audio/bounce-engine";
import { isBounceActive, setBounceActive } from "@/lib/audio/bounce-lock";
import { playbackEngine } from "@/lib/audio/playback-engine";
import { exportProjectMidi, projectHasExportableMidi } from "@/lib/midi/io";
import { compactScaleLabel, scaleLabel } from "@/lib/music/scale-labels";
import { barsToBeats } from "@/lib/project";
import { assertExportStemBatch, assertExportWavSize } from "../../../shared/import-limits";

interface TransportBarProps {
  composerOpen: boolean;
  onComposerToggle: () => void;
}

type ExportNotice = {
  kind: "success" | "error";
  message: string;
};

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

function bounceProgressLabel(progress: BounceProgress): string {
  const percent = Math.round(progress.progress * 100);
  if (
    progress.trackIndex !== undefined &&
    progress.trackCount !== undefined &&
    progress.trackName
  ) {
    if (progress.phase === "loading") {
      return `Loading assets ${percent}% (stem ${progress.trackIndex}/${progress.trackCount})`;
    }
    if (progress.phase === "rendering") {
      return `Rendering stem ${progress.trackIndex}/${progress.trackCount}: ${progress.trackName}`;
    }
    return `Encoding stem ${progress.trackIndex}/${progress.trackCount}: ${progress.trackName}`;
  }
  if (progress.phase === "loading") return `Loading assets ${percent}%`;
  if (progress.phase === "rendering") return "Rendering audio…";
  return "Encoding WAV…";
}

function suggestedExportStem(name: string): string {
  return name.replace(/\s+/g, "-").toLowerCase();
}

function throwIfExportAborted(signal: AbortSignal): void {
  if (signal.aborted) throw new BounceCancelledError();
}

export function TransportBar({ composerOpen, onComposerToggle }: TransportBarProps) {
  const { project, store, dispatch, canUndo, canRedo } = useProjectStore();
  const { isPlaying, play, stop } = usePlayback();
  const { cycleEnabled, toggleCycle } = useArrangementSession();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [bounceProgress, setBounceProgress] = useState<BounceProgress | null>(null);
  const [exportNotice, setExportNotice] = useState<ExportNotice | null>(null);
  const [draftMasterVolume, setDraftMasterVolume] = useState(project.masterVolume);
  const bounceAbortRef = useRef<AbortController | null>(null);
  const isDraggingMasterRef = useRef(false);
  const { beatsPerBar } = project.timeSignature;
  const projectEndBeat = barsToBeats(project.lengthBars, project.timeSignature);
  const isBouncing = bounceProgress !== null;
  const canExportMidi = projectHasExportableMidi(store.committed);

  useEffect(() => {
    if (isDraggingMasterRef.current) return;
    setDraftMasterVolume(project.masterVolume);
  }, [project.masterVolume]);

  useEffect(() => {
    if (!exportNotice) return;
    const timeout = window.setTimeout(() => setExportNotice(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [exportNotice]);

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

  const handleExportMidi = async () => {
    if (!canExportMidi) return;
    setExportNotice(null);

    try {
      const buffer = exportProjectMidi(store.committed);
      const saved = await window.composer.files.exportMidi(
        `${suggestedExportStem(store.committed.name)}.mid`,
        new Uint8Array(buffer),
      );
      if (saved) {
        setExportNotice({ kind: "success", message: "MIDI tracks exported." });
      }
    } catch (error) {
      console.error("MIDI export failed", error);
      setExportNotice({ kind: "error", message: "Couldn’t export MIDI." });
    }
  };

  const handleCancelBounce = () => {
    bounceAbortRef.current?.abort();
  };

  const handleExportWav = async () => {
    if (isBounceActive() || bounceAbortRef.current) return;

    setExportNotice(null);
    if (isPlaying) stop();

    const controller = new AbortController();
    bounceAbortRef.current = controller;
    setBounceActive(true);
    setBounceProgress({ phase: "loading", progress: 0, missingAssets: [] });

    try {
      const result = await bounceProjectToWav(store.committed, {
        signal: controller.signal,
        onProgress: setBounceProgress,
      });

      throwIfExportAborted(controller.signal);

      if (result.missingAssets.length > 0) {
        const skipped = result.missingAssets.length;
        const proceed = window.confirm(
          `${skipped} audio asset${skipped === 1 ? " was" : "s were"} missing and skipped in this bounce. Save the WAV anyway?`,
        );
        if (!proceed) return;
      }

      throwIfExportAborted(controller.signal);
      assertExportWavSize(result.wav.byteLength);

      const saved = await window.composer.files.exportWav(
        `${suggestedExportStem(store.committed.name)}.wav`,
        result.wav,
      );
      if (saved) {
        setExportNotice({ kind: "success", message: "Song exported as WAV." });
      }
    } catch (error) {
      if (!(error instanceof BounceCancelledError)) {
        console.error("WAV bounce failed", error);
        setExportNotice({ kind: "error", message: "Couldn’t export the song as WAV." });
      }
    } finally {
      bounceAbortRef.current = null;
      setBounceActive(false);
      setBounceProgress(null);
    }
  };

  const handleExportStems = async () => {
    if (isBounceActive() || bounceAbortRef.current) return;

    setExportNotice(null);
    if (isPlaying) stop();

    const controller = new AbortController();
    bounceAbortRef.current = controller;
    setBounceActive(true);
    setBounceProgress({ phase: "loading", progress: 0, missingAssets: [] });

    try {
      const stems = await bounceProjectStemsToWav(store.committed, {
        signal: controller.signal,
        onProgress: setBounceProgress,
      });

      throwIfExportAborted(controller.signal);

      if (stems.length === 0) {
        setExportNotice({
          kind: "error",
          message: "No tracks contain content to export as stems.",
        });
        return;
      }

      const missingAssets = [
        ...new Set(stems.flatMap((stem) => stem.missingAssets)),
      ];
      if (missingAssets.length > 0) {
        const skipped = missingAssets.length;
        const proceed = window.confirm(
          `${skipped} audio asset${skipped === 1 ? " was" : "s were"} missing and skipped in this bounce. Save the stems anyway?`,
        );
        if (!proceed) return;
      }

      throwIfExportAborted(controller.signal);
      const exports = stems.map((stem) => ({
        fileName: stem.fileName,
        data: stem.wav,
      }));
      assertExportStemBatch(exports);

      const saved = await window.composer.files.exportWavStems(exports);
      if (saved) {
        setExportNotice({
          kind: "success",
          message: `${exports.length} ${exports.length === 1 ? "stem" : "stems"} exported.`,
        });
      }
    } catch (error) {
      if (!(error instanceof BounceCancelledError)) {
        console.error("Stem bounce failed", error);
        setExportNotice({ kind: "error", message: "Couldn’t export track stems." });
      }
    } finally {
      bounceAbortRef.current = null;
      setBounceActive(false);
      setBounceProgress(null);
    }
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

      <div className="editor-transport-center">
        <h1 className="truncate text-sm font-semibold tracking-tight">{project.name}</h1>
      </div>

      <div className="editor-transport-end">
        {isBouncing ? (
          <div className="flex min-w-0 items-center gap-2" aria-live="polite">
            <LoaderCircle size={14} className="shrink-0 animate-spin text-muted-foreground" />
            <span className="truncate text-xs text-muted-foreground tabular-nums">
              {bounceProgressLabel(bounceProgress)}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0"
              onClick={handleCancelBounce}
            >
              Cancel
            </Button>
          </div>
        ) : (
          <>
            <div className="editor-master-volume-control min-w-0">
              <span className="editor-ui-caption shrink-0 uppercase text-muted-foreground">
                Master
              </span>
              <Slider
                className="editor-master-volume-slider"
                min={0}
                max={1}
                step={0.01}
                value={[draftMasterVolume]}
                onValueChange={([volume]) => setDraftMasterVolume(volume)}
                onValueCommit={commitMasterVolume}
                onPointerDown={beginMasterDrag}
                onKeyDown={(event) => {
                  event.stopPropagation();
                  if (event.key === "Escape") {
                    event.preventDefault();
                    cancelMasterDrag();
                  }
                }}
                onBlur={cancelMasterDrag}
                aria-label="Master volume"
              />
            </div>
            <Popover open={exportOpen} onOpenChange={setExportOpen}>
              <PopoverTrigger asChild>
                <Button type="button" variant="ghost" size="sm" className="shrink-0">
                  <Download size={14} />
                  Export
                  <ChevronDown size={14} className="opacity-60" />
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-60 p-1">
                <div className="flex flex-col gap-0.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-auto flex-col items-start gap-0.5 py-2"
                    onClick={() => {
                      setExportOpen(false);
                      void handleExportWav();
                    }}
                  >
                    <span>Song as WAV</span>
                    <span className="text-xs font-normal text-muted-foreground">
                      Full audible mix
                    </span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-auto flex-col items-start gap-0.5 py-2"
                    disabled={!canExportMidi}
                    onClick={() => {
                      setExportOpen(false);
                      void handleExportMidi();
                    }}
                  >
                    <span>MIDI tracks</span>
                    <span className="text-xs font-normal text-muted-foreground">
                      {canExportMidi ? "All MIDI clips in the song" : "No MIDI notes in this song"}
                    </span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-auto flex-col items-start gap-0.5 py-2"
                    onClick={() => {
                      setExportOpen(false);
                      void handleExportStems();
                    }}
                  >
                    <span>Track stems as WAV</span>
                    <span className="text-xs font-normal text-muted-foreground">
                      One pre-master file per track
                    </span>
                  </Button>
                </div>
              </PopoverContent>
            </Popover>
          </>
        )}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              className="shrink-0"
              onClick={onComposerToggle}
              aria-label={composerOpen ? "Hide Composer" : "Show Composer"}
              aria-pressed={composerOpen}
              disabled={isBouncing}
            >
              {composerOpen ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{composerOpen ? "Hide Composer" : "Show Composer"}</TooltipContent>
        </Tooltip>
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

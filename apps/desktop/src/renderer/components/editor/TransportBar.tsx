"use client";

import { useState } from "react";
import {
  Play,
  Square,
  Repeat,
  Undo2,
  Redo2,
  Download,
  PanelRightClose,
  PanelRightOpen,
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
import { useProjectStore } from "@/hooks/useProjectStore";
import { usePlayback } from "@/hooks/usePlayback";
import { usePlaybackBeat } from "@/hooks/usePlaybackBeat";
import { playbackEngine } from "@/lib/audio/playback-engine";
import { exportProjectMidi } from "@/lib/midi/io";
import { barsToBeats, beatsToBars } from "@/lib/project";

interface TransportBarProps {
  composerOpen: boolean;
  onComposerToggle: () => void;
}

function TransportBeatReadout({
  tempo,
  timeSignature,
  onTempoClick,
}: {
  tempo: number;
  timeSignature: { beatsPerBar: number; beatUnit: number };
  onTempoClick: () => void;
}) {
  const currentBeat = usePlaybackBeat();
  const currentBar = Math.floor(beatsToBars(currentBeat, timeSignature));
  const { beatsPerBar } = timeSignature;

  return (
    <div className="editor-transport-readout" aria-live="polite">
      <span className="font-mono text-sm tabular-nums whitespace-nowrap">
        {String(currentBar + 1).padStart(2, "0")}
        <span className="text-muted-foreground">
          :{String(Math.floor((currentBeat % beatsPerBar) + 1)).padStart(2, "0")}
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
      </span>
    </div>
  );
}

export function TransportBar({ composerOpen, onComposerToggle }: TransportBarProps) {
  const { project, store, dispatch, canUndo, canRedo } = useProjectStore();
  const { isPlaying, play, stop } = usePlayback();
  const { cycleEnabled, toggleCycle } = useArrangementSession();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { beatsPerBar } = project.timeSignature;
  const projectEndBeat = barsToBeats(project.lengthBars, project.timeSignature);

  const handleExport = async () => {
    const buffer = exportProjectMidi(store.committed);
    await window.composer.files.exportMidi(
      `${store.committed.name.replace(/\s+/g, "-").toLowerCase()}.mid`,
      new Uint8Array(buffer),
    );
  };

  return (
    <header className="editor-transport" role="toolbar" aria-label="Transport controls">
      <div className="flex items-center gap-2 min-w-0">
        <div className="flex items-center gap-1 rounded-md bg-secondary p-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon-sm"
                onClick={isPlaying ? stop : play}
                aria-label={isPlaying ? "Stop" : "Play"}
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
              >
                <Repeat size={16} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {cycleEnabled ? "Disable cycle playback" : "Enable cycle playback"}
            </TooltipContent>
          </Tooltip>
        </div>
        <div className="flex items-center gap-1">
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
          timeSignature={project.timeSignature}
          onTempoClick={() => setSettingsOpen(true)}
        />
      </div>

      <div className="flex items-center gap-2 min-w-0">
        <ComposerLogo size={18} className="text-muted-foreground" />
        <h1 className="truncate text-sm font-semibold tracking-tight">{project.name}</h1>
        <ProjectSettingsPopover open={settingsOpen} onOpenChange={setSettingsOpen} />
      </div>

      <div className="flex items-center gap-2">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void handleExport()}
            >
              <Download size={14} />
              <span className="hidden sm:inline">Export MIDI</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent>Export MIDI</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              onClick={onComposerToggle}
              aria-label={composerOpen ? "Hide Composer" : "Show Composer"}
              aria-pressed={composerOpen}
            >
              {composerOpen ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{composerOpen ? "Hide Composer" : "Show Composer"}</TooltipContent>
        </Tooltip>
      </div>
    </header>
  );
}

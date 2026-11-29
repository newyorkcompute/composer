"use client";

import {
  Circle,
  Download,
  ChevronDown,
  LoaderCircle,
  Metronome,
  PanelLeft,
  PanelLeftClose,
  PanelRightClose,
  PanelRightOpen,
  Play,
  Repeat,
  Square,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuTrigger,
} from "@/components/ui/menu";
import { Slider } from "@/components/ui/slider";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { playbackEngine } from "@/lib/audio/playback-engine";

export function TransportBrowserToggle({
  browserOpen,
  onBrowserToggle,
}: {
  browserOpen: boolean;
  onBrowserToggle: () => void;
}) {
  return (
    <span className="editor-transport-disc">
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="shrink-0"
              onClick={onBrowserToggle}
              aria-label={browserOpen ? "Hide Browser" : "Show Browser"}
              aria-pressed={browserOpen}
            />
          }
        >
          {browserOpen ? <PanelLeftClose size={16} /> : <PanelLeft size={16} />}
        </TooltipTrigger>
        <TooltipContent>{browserOpen ? "Hide Browser" : "Show Browser"}</TooltipContent>
      </Tooltip>
    </span>
  );
}

interface TransportPlaybackClusterProps {
  isRecording: boolean;
  canRecord: boolean;
  isPlaying: boolean;
  isBouncing: boolean;
  cycleEnabled: boolean;
  beatsPerBar: number;
  projectEndBeat: number;
  onToggleRecording: () => void;
  onTransportToggle: () => void;
  onToggleCycle: (input: {
    playheadBeat: number;
    beatsPerBar: number;
    projectEndBeat: number;
  }) => void;
  metronomeEnabled: boolean;
  onMetronomeEnabledChange: (enabled: boolean) => void;
}

function RecordToggleButton({
  isRecording,
  canRecord,
  onToggleRecording,
}: {
  isRecording: boolean;
  canRecord: boolean;
  onToggleRecording: () => void;
}) {
  return (
    <span className="editor-transport-disc editor-transport-disc-record">
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={onToggleRecording}
              aria-label={isRecording ? "Stop recording" : "Record"}
              aria-pressed={isRecording}
              disabled={!canRecord && !isRecording}
              focusableWhenDisabled
            />
          }
        >
          <Circle
            size={16}
            className="text-destructive"
            fill={isRecording ? "currentColor" : "none"}
          />
        </TooltipTrigger>
        <TooltipContent>{isRecording ? "Stop recording (R)" : "Record (R)"}</TooltipContent>
      </Tooltip>
    </span>
  );
}

function PlayStopButton({
  active,
  disabled,
  onTransportToggle,
}: {
  active: boolean;
  disabled: boolean;
  onTransportToggle: () => void;
}) {
  return (
    <span className="editor-transport-disc-play">
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              size="icon-sm"
              onClick={onTransportToggle}
              aria-label={active ? "Stop" : "Play"}
              disabled={disabled}
              focusableWhenDisabled
            />
          }
        >
          {active ? (
            <Square size={16} fill="currentColor" />
          ) : (
            <Play size={16} fill="currentColor" />
          )}
        </TooltipTrigger>
        <TooltipContent>{active ? "Stop (Space)" : "Play (Space)"}</TooltipContent>
      </Tooltip>
    </span>
  );
}

function CycleToggleButton({
  cycleEnabled,
  disabled,
  onClick,
}: {
  cycleEnabled: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <span className="editor-transport-disc editor-transport-disc-toggle">
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              onClick={onClick}
              aria-label={cycleEnabled ? "Disable cycle" : "Enable cycle"}
              aria-pressed={cycleEnabled}
              disabled={disabled}
              focusableWhenDisabled
            />
          }
        >
          <Repeat size={16} />
        </TooltipTrigger>
        <TooltipContent>
          {cycleEnabled ? "Disable cycle playback" : "Enable cycle playback"}
        </TooltipContent>
      </Tooltip>
    </span>
  );
}

function MetronomeToggleButton({
  metronomeEnabled,
  disabled,
  onMetronomeEnabledChange,
}: {
  metronomeEnabled: boolean;
  disabled: boolean;
  onMetronomeEnabledChange: (enabled: boolean) => void;
}) {
  return (
    <span className="editor-transport-disc editor-transport-disc-toggle">
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              onClick={() => onMetronomeEnabledChange(!metronomeEnabled)}
              aria-label="Metronome"
              aria-pressed={metronomeEnabled}
              disabled={disabled}
              focusableWhenDisabled
            />
          }
        >
          <Metronome size={16} />
        </TooltipTrigger>
        <TooltipContent>
          {metronomeEnabled ? "Disable metronome" : "Enable metronome"}
        </TooltipContent>
      </Tooltip>
    </span>
  );
}

export function TransportPlaybackCluster({
  isRecording,
  canRecord,
  isPlaying,
  isBouncing,
  cycleEnabled,
  beatsPerBar,
  projectEndBeat,
  onToggleRecording,
  onTransportToggle,
  onToggleCycle,
  metronomeEnabled,
  onMetronomeEnabledChange,
}: TransportPlaybackClusterProps) {
  return (
    <div className="editor-transport-playback-cluster">
      <RecordToggleButton
        isRecording={isRecording}
        canRecord={canRecord}
        onToggleRecording={onToggleRecording}
      />
      <PlayStopButton
        active={isPlaying || isRecording}
        disabled={isBouncing}
        onTransportToggle={onTransportToggle}
      />
      <CycleToggleButton
        cycleEnabled={cycleEnabled}
        disabled={isBouncing || isRecording}
        onClick={() =>
          onToggleCycle({
            playheadBeat: playbackEngine.getCurrentBeat(),
            beatsPerBar,
            projectEndBeat,
          })
        }
      />
      <MetronomeToggleButton
        metronomeEnabled={metronomeEnabled}
        disabled={isBouncing}
        onMetronomeEnabledChange={onMetronomeEnabledChange}
      />
    </div>
  );
}

interface TransportProjectStatusProps {
  isPreviewActive: boolean;
  isContentDirty: boolean;
}

export function TransportProjectStatus({
  isPreviewActive,
  isContentDirty,
}: TransportProjectStatusProps) {
  if (!isPreviewActive && !isContentDirty) return null;

  return (
    <div className="editor-transport-center">
      {isPreviewActive ? (
        <span className="editor-transport-status editor-transport-status-preview">
          Unapplied preview
        </span>
      ) : (
        <span className="editor-transport-status editor-transport-status-dirty">
          Unsaved changes
        </span>
      )}
    </div>
  );
}

interface TransportBounceProgressProps {
  bounceProgressText: string;
  onCancel: () => void;
}

export function TransportBounceProgress({
  bounceProgressText,
  onCancel,
}: TransportBounceProgressProps) {
  return (
    <div className="flex min-w-0 max-w-full items-center gap-2" aria-live="polite">
      <LoaderCircle size={14} className="shrink-0 animate-spin text-muted-foreground" />
      <span className="min-w-0 truncate text-xs text-muted-foreground tabular-nums" title={bounceProgressText}>
        {bounceProgressText}
      </span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="shrink-0"
        onClick={onCancel}
      >
        Cancel
      </Button>
    </div>
  );
}

interface TransportEndControlsProps {
  draftMasterVolume: number;
  onDraftMasterVolumeChange: (volume: number) => void;
  onCommitMasterVolume: (volume: number[]) => void;
  onBeginMasterDrag: () => void;
  onCancelMasterDrag: () => void;
  exportOpen: boolean;
  onExportOpenChange: (open: boolean) => void;
  canExportMidi: boolean;
  onExportWav: () => void;
  onExportMidi: () => void;
  onExportStems: () => void;
  composerOpen: boolean;
  onComposerToggle: () => void;
}

export function TransportEndControls({
  draftMasterVolume,
  onDraftMasterVolumeChange,
  onCommitMasterVolume,
  onBeginMasterDrag,
  onCancelMasterDrag,
  exportOpen,
  onExportOpenChange,
  canExportMidi,
  onExportWav,
  onExportMidi,
  onExportStems,
  composerOpen,
  onComposerToggle,
}: TransportEndControlsProps) {
  return (
    <>
      <div className="editor-master-volume-control min-w-0">
        <span className="editor-ui-caption shrink-0 uppercase text-muted-foreground">
          Master
        </span>
        <Slider
          editor="master"
          min={0}
          max={1}
          step={0.01}
          value={[draftMasterVolume]}
          onValueChange={([volume]) => onDraftMasterVolumeChange(volume)}
          onValueCommit={onCommitMasterVolume}
          onPointerDown={onBeginMasterDrag}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Escape") {
              event.preventDefault();
              onCancelMasterDrag();
            }
          }}
          onBlur={onCancelMasterDrag}
          aria-label="Master volume"
        />
      </div>
      <Menu
        open={exportOpen}
        onOpenChange={onExportOpenChange}
        onAction={(value) => {
          switch (value) {
            case "wav":
              onExportWav();
              break;
            case "midi":
              onExportMidi();
              break;
            case "stems":
              onExportStems();
              break;
          }
        }}
      >
        <MenuTrigger variant="ghost" size="sm" className="shrink-0">
          <Download size={14} aria-hidden />
          Export
          <ChevronDown size={14} className="opacity-60" aria-hidden />
        </MenuTrigger>
        <MenuContent align="end" className="w-60">
          <div className="flex flex-col gap-0.5">
            <MenuItem
              value="wav"
              label="Song as WAV"
              stack
            >
              <span>Song as WAV</span>{" "}
              <span className="text-xs font-normal text-muted-foreground">
                Full audible mix
              </span>
            </MenuItem>
            <MenuItem
              value="midi"
              label="MIDI tracks"
              disabled={!canExportMidi}
              stack
            >
              <span>MIDI tracks</span>{" "}
              <span className="text-xs font-normal text-muted-foreground">
                {canExportMidi
                  ? "All MIDI clips in the song"
                  : "No MIDI notes in this song"}
              </span>
            </MenuItem>
            <MenuItem
              value="stems"
              label="Track stems as WAV"
              stack
            >
              <span>Track stems as WAV</span>{" "}
              <span className="text-xs font-normal text-muted-foreground">
                One pre-master file per track
              </span>
            </MenuItem>
          </div>
        </MenuContent>
      </Menu>
      <span className="editor-transport-disc">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="shrink-0"
                onClick={onComposerToggle}
                aria-label={composerOpen ? "Hide Composer" : "Show Composer"}
                aria-pressed={composerOpen}
              />
            }
          >
            {composerOpen ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
          </TooltipTrigger>
          <TooltipContent>{composerOpen ? "Hide Composer" : "Show Composer"}</TooltipContent>
        </Tooltip>
      </span>
    </>
  );
}

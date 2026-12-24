"use client";

import {
  Circle,
  Download,
  KeyboardMusic,
  LoaderCircle,
  MessageSquare,
  Metronome,
  PanelLeft,
  PanelLeftClose,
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
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { KEYBOARD_SHORTCUT_LABEL } from "@/lib/midi/typing-keys";
import { playbackEngine } from "@/lib/audio/playback-engine";
import { InputLevelMeter } from "./InputLevelMeter";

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
  showsInputLevel: boolean;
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
  keyboardOpen: boolean;
  onKeyboardToggle: () => void;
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

function KeyboardToggleButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <span className="editor-transport-disc editor-transport-disc-toggle">
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              onClick={onToggle}
              // Keeps focus off the button, so Space still plays the song.
              onMouseDown={(event) => event.preventDefault()}
              aria-label="On-screen keyboard"
              aria-pressed={open}
            />
          }
        >
          <KeyboardMusic size={16} />
        </TooltipTrigger>
        <TooltipContent>
          {open ? "Hide keyboard" : "Play notes with your keyboard"} ({KEYBOARD_SHORTCUT_LABEL})
        </TooltipContent>
      </Tooltip>
    </span>
  );
}

export function TransportPlaybackCluster({
  isRecording,
  showsInputLevel,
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
  keyboardOpen,
  onKeyboardToggle,
}: TransportPlaybackClusterProps) {
  return (
    <div className="editor-transport-playback-cluster">
      {showsInputLevel && <InputLevelMeter className="editor-transport-input-level" />}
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
      <KeyboardToggleButton open={keyboardOpen} onToggle={onKeyboardToggle} />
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
    <>
      {isPreviewActive ? (
        <span className="editor-transport-status editor-transport-status-preview">
          Unapplied preview
        </span>
      ) : (
        <span className="editor-transport-status editor-transport-status-dirty">
          Unsaved changes
        </span>
      )}
    </>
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
        <span className="editor-transport-disc">
          <Tooltip>
            <TooltipTrigger
              render={
                <MenuTrigger variant="ghost" size="icon-sm" className="shrink-0" aria-label="Export" />
              }
            >
              <Download size={16} />
            </TooltipTrigger>
            <TooltipContent>Export</TooltipContent>
          </Tooltip>
        </span>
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
                aria-label="Ask Composer"
                aria-pressed={composerOpen}
              />
            }
          >
            <MessageSquare size={16} />
          </TooltipTrigger>
          <TooltipContent>{composerOpen ? "Hide chat" : "Ask Composer"}</TooltipContent>
        </Tooltip>
      </span>
    </>
  );
}

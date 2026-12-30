"use client";

import type { ComponentProps, ReactNode } from "react";
import {
  Circle,
  Download,
  KeyboardMusic,
  LoaderCircle,
  Megaphone,
  MessageSquare,
  Metronome,
  PanelLeft,
  PanelLeftClose,
  Play,
  Repeat,
  Square,
} from "lucide-react";

import { Button } from "@composer/ui/components/button";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuTrigger,
} from "@composer/ui/components/menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@composer/ui/components/tooltip";
import {
  isSongFormat,
  SONG_FORMAT_IDS,
  SONG_FORMATS,
  type SongFormat,
} from "../../../shared/song-formats";
import { KEYBOARD_SHORTCUT_LABEL } from "@/lib/midi/typing-keys";
import { InputLevelMeter } from "./InputLevelMeter";

/** A round icon button in the transport bar, with its tooltip. */
export function TransportButton({
  label,
  tooltip,
  icon,
  discClassName = "editor-transport-disc",
  ...buttonProps
}: {
  label: string;
  tooltip: ReactNode;
  icon: ReactNode;
  discClassName?: string;
} & Pick<
  ComponentProps<typeof Button>,
  | "variant"
  | "className"
  | "aria-pressed"
  | "disabled"
  | "focusableWhenDisabled"
  | "onClick"
  | "onMouseDown"
>) {
  return (
    <span className={discClassName}>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={label}
              {...buttonProps}
            />
          }
        >
          {icon}
        </TooltipTrigger>
        <TooltipContent>{tooltip}</TooltipContent>
      </Tooltip>
    </span>
  );
}

const TOGGLE_DISC = "editor-transport-disc editor-transport-disc-toggle";

export function TransportBrowserToggle({
  browserOpen,
  onBrowserToggle,
}: {
  browserOpen: boolean;
  onBrowserToggle: () => void;
}) {
  const label = browserOpen ? "Hide Browser" : "Show Browser";
  return (
    <TransportButton
      label={label}
      tooltip={label}
      icon={browserOpen ? <PanelLeftClose size={16} /> : <PanelLeft size={16} />}
      className="shrink-0"
      aria-pressed={browserOpen}
      onClick={onBrowserToggle}
    />
  );
}

interface TransportPlaybackClusterProps {
  isRecording: boolean;
  showsInputLevel: boolean;
  canRecord: boolean;
  isPlaying: boolean;
  isBouncing: boolean;
  cycleEnabled: boolean;
  onToggleRecording: () => void;
  onTransportToggle: () => void;
  onToggleCycle: () => void;
  metronomeEnabled: boolean;
  onToggleMetronome: () => void;
  keyboardOpen: boolean;
  onKeyboardToggle: () => void;
}

export function TransportPlaybackCluster({
  isRecording,
  showsInputLevel,
  canRecord,
  isPlaying,
  isBouncing,
  cycleEnabled,
  onToggleRecording,
  onTransportToggle,
  onToggleCycle,
  metronomeEnabled,
  onToggleMetronome,
  keyboardOpen,
  onKeyboardToggle,
}: TransportPlaybackClusterProps) {
  const active = isPlaying || isRecording;
  return (
    <div className="editor-transport-playback-cluster">
      {showsInputLevel && <InputLevelMeter className="editor-transport-input-level" />}
      <TransportButton
        discClassName="editor-transport-disc editor-transport-disc-record"
        label={isRecording ? "Stop recording" : "Record"}
        tooltip={isRecording ? "Stop recording (R)" : "Record (R)"}
        icon={
          <Circle
            size={16}
            className="text-destructive"
            fill={isRecording ? "currentColor" : "none"}
          />
        }
        aria-pressed={isRecording}
        disabled={!canRecord && !isRecording}
        focusableWhenDisabled
        onClick={onToggleRecording}
      />
      <TransportButton
        discClassName="editor-transport-disc-play"
        variant="default"
        label={active ? "Stop" : "Play"}
        tooltip={active ? "Stop (Space)" : "Play (Space)"}
        icon={
          active ? <Square size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />
        }
        disabled={isBouncing}
        focusableWhenDisabled
        onClick={onTransportToggle}
      />
      <TransportButton
        discClassName={TOGGLE_DISC}
        label={cycleEnabled ? "Disable cycle" : "Enable cycle"}
        tooltip={cycleEnabled ? "Disable cycle playback (C)" : "Enable cycle playback (C)"}
        icon={<Repeat size={16} />}
        aria-pressed={cycleEnabled}
        disabled={isBouncing || isRecording}
        focusableWhenDisabled
        onClick={onToggleCycle}
      />
      <TransportButton
        discClassName={TOGGLE_DISC}
        label="Metronome"
        tooltip={metronomeEnabled ? "Disable metronome (K)" : "Enable metronome (K)"}
        icon={<Metronome size={16} />}
        aria-pressed={metronomeEnabled}
        disabled={isBouncing}
        focusableWhenDisabled
        onClick={onToggleMetronome}
      />
      <TransportButton
        discClassName={TOGGLE_DISC}
        label="On-screen keyboard"
        tooltip={`${keyboardOpen ? "Hide keyboard" : "Play notes with your keyboard"} (${KEYBOARD_SHORTCUT_LABEL})`}
        icon={<KeyboardMusic size={16} />}
        aria-pressed={keyboardOpen}
        onClick={onKeyboardToggle}
        // Keeps focus off the button, so Space still plays the song.
        onMouseDown={(event) => event.preventDefault()}
      />
    </div>
  );
}

interface TransportProjectStatusProps {
  /** The song has no project yet, so its changes are only in a recovery copy. */
  needsSaving: boolean;
  /** Why the latest changes could not be saved into the project, if they could not. */
  autosaveError: string | null;
}

export function TransportProjectStatus({
  needsSaving,
  autosaveError,
}: TransportProjectStatusProps) {
  if (autosaveError) {
    return (
      <span role="alert" className="editor-transport-status editor-transport-status-error">
        <Tooltip>
          <TooltipTrigger>
            Auto-save failed<span className="sr-only">. {autosaveError}</span>
          </TooltipTrigger>
          <TooltipContent>{autosaveError}</TooltipContent>
        </Tooltip>
      </span>
    );
  }
  if (!needsSaving) return null;

  return (
    <span className="editor-transport-status editor-transport-status-dirty">
      Unsaved changes
    </span>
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
  canExportMidi: boolean;
  onExportSong: (format: SongFormat) => void;
  onExportMidi: () => void;
  onExportStems: () => void;
  onSendFeedback: () => void;
  composerOpen: boolean;
  onComposerToggle: () => void;
}

export function TransportEndControls({
  canExportMidi,
  onExportSong,
  onExportMidi,
  onExportStems,
  onSendFeedback,
  composerOpen,
  onComposerToggle,
}: TransportEndControlsProps) {
  return (
    <>
      <TransportButton
        label="Send feedback"
        tooltip="Send feedback"
        icon={<Megaphone size={16} />}
        className="shrink-0"
        onClick={onSendFeedback}
      />
      <Menu
        onAction={(value) => {
          switch (value) {
            case "midi":
              onExportMidi();
              break;
            case "stems":
              onExportStems();
              break;
            default:
              if (isSongFormat(value)) onExportSong(value);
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
            {SONG_FORMAT_IDS.map((format) => {
              const { label, hint } = SONG_FORMATS[format];
              return (
                <MenuItem key={format} value={format} label={`Song as ${label}`} stack>
                  <span>Song as {label}</span>{" "}
                  <span className="text-xs font-normal text-muted-foreground">{hint}</span>
                </MenuItem>
              );
            })}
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
      <TransportButton
        label="Ask Composer"
        tooltip={composerOpen ? "Hide chat" : "Ask Composer"}
        icon={<MessageSquare size={16} />}
        className="shrink-0"
        aria-pressed={composerOpen}
        onClick={onComposerToggle}
      />
    </>
  );
}

"use client";

import { useState, type ComponentProps, type ReactNode } from "react";
import {
  Circle,
  Download,
  Headphones,
  KeyboardMusic,
  LoaderCircle,
  MessageSquare,
  Metronome,
  PanelLeft,
  PanelLeftClose,
  Play,
  Repeat,
  Square,
  TriangleAlert,
} from "lucide-react";

import { ToolbarButton } from "@ui-sdk/react/toolbar";
import { Button } from "@composer/ui/components/button";
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "@composer/ui/components/menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@composer/ui/components/tooltip";
import type { BarRange } from "@composer/song";
import { formatBars, formatBarsLabel } from "@composer/song/format-bars";
import {
  isSongFormat,
  SONG_FORMAT_IDS,
  SONG_FORMATS,
  type SongFormat,
} from "../../../shared/song-formats";
import { useHearInput } from "@/hooks/useHearInput";
import { IS_MAC } from "@/lib/editor/is-mac";
import { CHAT_SHORTCUT, shortcutLabel } from "@/lib/editor/shortcut-list";
import { KEYBOARD_SHORTCUT_LABEL } from "@/lib/midi/typing-keys";
import { InputLevelMeter } from "./InputLevelMeter";

/** A round icon button in the transport bar, with its tooltip. */
export function TransportButton({
  label,
  tooltip,
  icon,
  discClassName = "editor-transport-disc",
  disabled,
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
  | "onClick"
  | "onMouseDown"
>) {
  return (
    <span className={discClassName}>
      <Tooltip>
        <TooltipTrigger
          render={
            <ToolbarButton
              disabled={disabled}
              render={<Button variant="ghost" size="icon-sm" aria-label={label} {...buttonProps} />}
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
  return (
    <TransportButton
      label="Show browser"
      tooltip={browserOpen ? "Hide browser" : "Show browser"}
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
}: TransportPlaybackClusterProps) {
  const active = isPlaying || isRecording;
  return (
    <div className="editor-transport-playback-cluster">
      {showsInputLevel && <InputLevelMeter className="editor-transport-input-level" />}
      <TransportButton
        discClassName="editor-transport-disc editor-transport-disc-record"
        label="Record"
        tooltip={isRecording ? "Stop recording (R)" : "Record (R)"}
        icon={
          <Circle
            size={16}
            className="text-(--color-danger-solid)"
            fill={isRecording ? "currentColor" : "none"}
          />
        }
        aria-pressed={isRecording}
        disabled={!canRecord && !isRecording}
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
        onClick={onTransportToggle}
      />
      <TransportButton
        discClassName={TOGGLE_DISC}
        label="Cycle"
        tooltip={cycleEnabled ? "Disable cycle playback (C)" : "Enable cycle playback (C)"}
        icon={<Repeat size={16} />}
        aria-pressed={cycleEnabled}
        disabled={isBouncing || isRecording}
        onClick={onToggleCycle}
      />
    </div>
  );
}

/** On its own, as it follows the selected track. */
function HearYourselfButton({ isRecording, disabled }: { isRecording: boolean; disabled: boolean }) {
  const { isOn, toggle } = useHearInput(isRecording);
  return (
    <TransportButton
      discClassName={TOGGLE_DISC}
      label="Hear yourself"
      tooltip={isOn ? "Stop hearing your microphone" : "Hear your microphone. Wear headphones."}
      icon={<Headphones size={16} />}
      aria-pressed={isOn}
      disabled={disabled && !isOn}
      onClick={toggle}
    />
  );
}

interface TransportToolsClusterProps {
  isRecording: boolean;
  isBouncing: boolean;
  metronomeEnabled: boolean;
  onToggleMetronome: () => void;
  keyboardOpen: boolean;
  onKeyboardToggle: () => void;
  /** The letters play the pads of a drum track, and not piano keys. */
  keyboardHasPads: boolean;
}

/** What helps while playing or recording, after the readout. */
export function TransportToolsCluster({
  isRecording,
  isBouncing,
  metronomeEnabled,
  onToggleMetronome,
  keyboardOpen,
  onKeyboardToggle,
  keyboardHasPads,
}: TransportToolsClusterProps) {
  const names = keyboardHasPads
    ? { label: "Drum pads", hide: "Hide drum pads", show: "Play drums with your keyboard" }
    : { label: "On-screen keyboard", hide: "Hide keyboard", show: "Play notes with your keyboard" };
  return (
    <div className="flex shrink-0 items-center gap-1">
      <TransportButton
        discClassName={TOGGLE_DISC}
        label="Metronome"
        tooltip={metronomeEnabled ? "Disable metronome (K)" : "Enable metronome (K)"}
        icon={<Metronome size={16} />}
        aria-pressed={metronomeEnabled}
        disabled={isBouncing}
        onClick={onToggleMetronome}
      />
      <HearYourselfButton isRecording={isRecording} disabled={isBouncing} />
      <TransportButton
        discClassName={TOGGLE_DISC}
        label={names.label}
        tooltip={`${keyboardOpen ? names.hide : names.show} (${KEYBOARD_SHORTCUT_LABEL})`}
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
          <TooltipTrigger render={<ToolbarButton />}>
            <span className="flex items-center gap-1">
              <TriangleAlert size={14} aria-hidden />
              <span className="editor-transport-status-text">Auto-save failed</span>
              <span className="sr-only">. {autosaveError}</span>
            </span>
          </TooltipTrigger>
          <TooltipContent>{autosaveError}</TooltipContent>
        </Tooltip>
      </span>
    );
  }
  if (!needsSaving) return null;

  return (
    <span className="editor-transport-status editor-transport-status-dirty" title="Unsaved changes">
      <span className="sr-only">Unsaved changes</span>
    </span>
  );
}

interface TransportBounceProgressProps {
  bounceProgressText: string;
  onCancel: (() => void) | undefined;
}

export function TransportBounceProgress({
  bounceProgressText,
  onCancel,
}: TransportBounceProgressProps) {
  return (
    <div className="editor-transport-bounce flex min-w-0 max-w-full items-center gap-2" aria-live="polite">
      <LoaderCircle size={14} className="shrink-0 animate-spin text-muted-foreground" />
      <span className="min-w-0 truncate text-xs text-muted-foreground tabular-nums" title={bounceProgressText}>
        {bounceProgressText}
      </span>
      {onCancel && (
        <ToolbarButton
          render={<Button variant="outline" size="sm" className="shrink-0" onClick={onCancel} />}
        >
          Cancel
        </ToolbarButton>
      )}
    </div>
  );
}

interface TransportExportMenuProps {
  disabled: boolean;
  canExportMidi: boolean;
  /** What can be exported in place of the whole song. */
  selectedBars: BarRange | null;
  onExportSong: (format: SongFormat, bars?: BarRange) => void;
  onExportMidi: (bars?: BarRange) => void;
  onExportStems: (bars?: BarRange) => void;
  /** Undefined where songs can't go on the website. */
  onPublishSong: (() => void) | undefined;
}

export function TransportExportMenu({
  disabled,
  canExportMidi,
  selectedBars,
  onExportSong,
  onExportMidi,
  onExportStems,
  onPublishSong,
}: TransportExportMenuProps) {
  const [isOnlyBars, setIsOnlyBars] = useState(false);
  const bars = (isOnlyBars && selectedBars) || undefined;
  return (
    <Menu
      // Each export starts from the whole song, so that nobody gets a part of it by surprise.
      onOpenChange={(isOpen) => {
        if (isOpen) setIsOnlyBars(false);
      }}
      onAction={(value) => {
        switch (value) {
          case "publish":
            onPublishSong?.();
            break;
          case "midi":
            onExportMidi(bars);
            break;
          case "stems":
            onExportStems(bars);
            break;
          default:
            if (isSongFormat(value)) onExportSong(value, bars);
        }
      }}
    >
      <span className="editor-transport-disc">
        <Tooltip>
          <TooltipTrigger
            render={
              <ToolbarButton
                disabled={disabled}
                render={
                  <MenuTrigger variant="ghost" size="icon-sm" className="shrink-0" aria-label="Export" />
                }
              />
            }
          >
            <Download size={16} />
          </TooltipTrigger>
          <TooltipContent>Export</TooltipContent>
        </Tooltip>
      </span>
      <MenuContent align="end" className="w-60">
        <div className="flex flex-col gap-0.5">
          {onPublishSong && (
            <>
              <MenuItem value="publish" label="Publish song" stack>
                <span>Publish song…</span>{" "}
                <span className="text-xs font-normal text-muted-foreground">A page on heycomposer.com to share</span>
              </MenuItem>
              <MenuSeparator />
            </>
          )}
          <MenuCheckboxItem
            value="only-bars"
            disabled={!selectedBars}
            checked={bars !== undefined}
            onCheckedChange={setIsOnlyBars}
            hint={selectedBars ? "Leaves out the rest of the song" : "Drag above the bar numbers first"}
          >
            {selectedBars ? `Only ${formatBars(selectedBars)}` : "Only selected bars"}
          </MenuCheckboxItem>
          <MenuSeparator />
          {SONG_FORMAT_IDS.map((format) => {
            const { label, hint } = SONG_FORMATS[format];
            const title = `${bars ? formatBarsLabel(bars) : "Song"} as ${label}`;
            return (
              <MenuItem key={format} value={format} label={title} stack>
                <span>{title}</span>{" "}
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
  );
}

/** The only filled button on its side of the bar, until the chat is open. */
export function TransportChatButton({
  chatOpen,
  onChatToggle,
}: {
  chatOpen: boolean;
  onChatToggle: () => void;
}) {
  return (
    <TransportButton
      discClassName={chatOpen ? "editor-transport-disc" : "editor-transport-disc-play"}
      variant={chatOpen ? "ghost" : "default"}
      label="AI Chat"
      tooltip={`${chatOpen ? "Hide chat" : "AI Chat"} (${shortcutLabel(CHAT_SHORTCUT, IS_MAC)})`}
      icon={<MessageSquare size={16} />}
      className="shrink-0"
      aria-pressed={chatOpen}
      onClick={onChatToggle}
    />
  );
}

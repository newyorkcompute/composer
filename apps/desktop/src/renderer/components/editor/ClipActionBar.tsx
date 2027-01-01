"use client";

import type { ReactNode } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Plus, SlidersHorizontal } from "lucide-react";
import { Toolbar, ToolbarButton, ToolbarSeparator } from "@ui-sdk/react/toolbar";
import { formatBars } from "@composer/song/format-bars";
import { Button } from "@composer/ui/components/button";
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "@composer/ui/components/menu";
import { useComposerBusy } from "@/hooks/useComposerBusy";
import type { AudioClipEdits } from "@/hooks/useAudioClipEdits";
import { usePreloadTakes } from "@/hooks/usePreloadTakes";
import { useProjectStore } from "@/hooks/useProjectStore";
import {
  addLayerRequest,
  canTryAnother,
  LAYER_PARTS,
  layerBarRange,
  tryAnotherRequest,
  type ChatRequest,
} from "@/lib/agent/chat-request";
import { arrangementRows, rowOfTrack } from "@/lib/editor/arrangement-rows";
import { switchTakeBy } from "@/lib/editor/take-switch";
import { clipActionBarPlacement } from "@/lib/editor/clip-action-bar-placement";
import {
  findMidiClipById,
  isPreviewOnlyClip,
  takeChoice,
  type AudioClip,
  type MidiClip,
} from "@composer/song";
import { useAudioEditorSelection } from "./useAudioEditorSelection";

interface ClipActionBarProps {
  audioClipEdits: AudioClipEdits;
  pixelsPerBeat: number;
  trackRowHeight: number;
  /** While the clip is being dragged, for example. */
  hidden: boolean;
  onChatRequest: (request: ChatRequest) => void;
  onOpenDetails?: () => void;
}

/** What to do next with the selected clip, right beside it. MIDI clips only get their takes. */
export function ClipActionBar(props: ClipActionBarProps) {
  const { project, store } = useProjectStore();
  const [clipId, ...otherClipIds] = project.selection.clipIds;
  const midiClip =
    clipId && otherClipIds.length === 0 ? findMidiClipById(project, clipId)?.clip : undefined;
  if (!midiClip) return <AudioClipActionBar {...props} />;
  if (
    props.hidden ||
    midiClip.locked ||
    isPreviewOnlyClip(store, midiClip.trackId, midiClip.id) ||
    takeChoice(midiClip).numbers.length < 2
  ) {
    return null;
  }
  return (
    <ClipActionToolbar
      clip={midiClip}
      pixelsPerBeat={props.pixelsPerBeat}
      trackRowHeight={props.trackRowHeight}
    >
      <TakeSwitcher clip={midiClip} />
    </ClipActionToolbar>
  );
}

function AudioClipActionBar({
  audioClipEdits,
  pixelsPerBeat,
  trackRowHeight,
  hidden,
  onChatRequest,
  onOpenDetails,
}: ClipActionBarProps) {
  const { selectedClip: clip, isPreviewClip, isLocked } =
    useAudioEditorSelection();
  usePreloadTakes(clip);
  const { project } = useProjectStore();
  const controlsDisabled = useComposerBusy();

  if (!clip || hidden || isPreviewClip || isLocked) return null;

  return (
    <ClipActionToolbar
      clip={clip}
      pixelsPerBeat={pixelsPerBeat}
      trackRowHeight={trackRowHeight}
    >
      <AddLayerMenu
        clip={clip}
        disabled={controlsDisabled}
        onChatRequest={onChatRequest}
      />
      <ToolbarSeparator className="editor-clip-action-separator" />
      {takeChoice(clip).numbers.length > 1 && (
        <>
          <TakeSwitcher clip={clip} />
          <ToolbarSeparator className="editor-clip-action-separator" />
        </>
      )}
      {canTryAnother(clip, project) && (
        <ToolbarButton
          disabled={controlsDisabled}
          onClick={() => onChatRequest(tryAnotherRequest(clip))}
          render={<Button type="button" variant="ghost" size="xs" />}
        >
          Try another
        </ToolbarButton>
      )}
      <ToolbarButton
        onClick={() => void audioClipEdits.sliceAtHits(clip.id)}
        render={<Button type="button" variant="ghost" size="xs" />}
      >
        Slice at hits
      </ToolbarButton>
      <ToolbarButton
        aria-pressed={clip.reversedFromBeats !== undefined}
        onClick={() => audioClipEdits.toggleReverse(clip.id)}
        render={
          <Button
            type="button"
            variant={clip.reversedFromBeats === undefined ? "ghost" : "secondary"}
            size="xs"
          />
        }
      >
        Reverse
      </ToolbarButton>
      <ToolbarButton
        aria-label="More in the audio editor"
        title="More in the audio editor"
        onClick={onOpenDetails}
        render={<Button type="button" variant="ghost" size="icon-xs" />}
      >
        <SlidersHorizontal aria-hidden />
      </ToolbarButton>
    </ClipActionToolbar>
  );
}

function ClipActionToolbar({
  clip,
  pixelsPerBeat,
  trackRowHeight,
  children,
}: Pick<ClipActionBarProps, "pixelsPerBeat" | "trackRowHeight"> & {
  clip: MidiClip | AudioClip;
  children: ReactNode;
}) {
  const { project } = useProjectStore();
  const rows = arrangementRows(project);
  if (rowOfTrack(rows, clip.trackId) === -1) return null;
  const { row, side } = clipActionBarPlacement(clip, rows, pixelsPerBeat);

  return (
    <div
      className="editor-clip-action-area"
      data-side={side}
      style={{
        "--clip-left": `${clip.startBeat * pixelsPerBeat}px`,
        "--clip-right": `${(clip.startBeat + clip.durationBeats) * pixelsPerBeat}px`,
        "--clip-row-top": `${row * trackRowHeight}px`,
        "--clip-row-height": `${trackRowHeight}px`,
      }}
    >
      <Toolbar aria-label={`Actions for ${clip.name}`} className="editor-clip-action-bar">
        {children}
      </Toolbar>
    </div>
  );
}

function AddLayerMenu({
  clip,
  disabled,
  onChatRequest,
}: {
  clip: AudioClip;
  disabled: boolean;
  onChatRequest: (request: ChatRequest) => void;
}) {
  const { project } = useProjectStore();
  const track = project.tracks.find(({ id }) => id === clip.trackId);
  if (track?.kind !== "audio") return null;
  const barRange = layerBarRange(clip, track, project);
  return (
    <Menu>
      <ToolbarButton
        disabled={disabled}
        render={<MenuTrigger variant="default" size="xs" />}
      >
        <Plus aria-hidden />
        Add a layer
        <ChevronDown aria-hidden />
      </ToolbarButton>
      <MenuContent align="start" aria-label="Add a layer">
        <MenuGroup>
          <MenuGroupLabel variant="caption">
            Written to fit {formatBars(barRange)}
          </MenuGroupLabel>
          {LAYER_PARTS.map((part) => (
            <MenuItem
              key={part}
              value={part}
              compact
              onSelect={() => onChatRequest(addLayerRequest(barRange, part))}
            >
              {part}
            </MenuItem>
          ))}
        </MenuGroup>
        <MenuSeparator />
        <MenuItem
          value="other"
          compact
          onSelect={() => onChatRequest(addLayerRequest(barRange))}
        >
          Describe it…
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

function TakeSwitcher({ clip }: { clip: MidiClip | AudioClip }) {
  const { dispatch } = useProjectStore();
  const { numbers, playing, heard } = takeChoice(clip);
  // Another whole take would undo the choices. The audio editor has all of them.
  if (heard.length > 1) {
    return <span className="px-1.5 text-xs">Parts of {heard.length} takes</span>;
  }
  return (
    <>
      <ToolbarButton
        aria-label="Previous take"
        onClick={() => dispatch(switchTakeBy(clip, -1))}
        render={<Button type="button" variant="ghost" size="icon-xs" />}
      >
        <ChevronLeft aria-hidden />
      </ToolbarButton>
      <output aria-label="Playing take" className="text-xs tabular-nums">
        Take {playing}
      </output>
      <ToolbarButton
        aria-label="Next take"
        onClick={() => dispatch(switchTakeBy(clip, 1))}
        render={<Button type="button" variant="ghost" size="icon-xs" />}
      >
        <ChevronRight aria-hidden />
      </ToolbarButton>
      <ToolbarButton
        title="Remove the other takes"
        onClick={() =>
          dispatch({
            type: "REMOVE_CLIP_TAKES",
            clipId: clip.id,
            takeNumbers: numbers.filter((number) => number !== playing),
          })
        }
        render={<Button type="button" variant="ghost" size="xs" />}
      >
        Keep this one
      </ToolbarButton>
    </>
  );
}

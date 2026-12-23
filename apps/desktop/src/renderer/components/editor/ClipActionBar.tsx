"use client";

import { ChevronDown, ChevronLeft, ChevronRight, Plus, SlidersHorizontal } from "lucide-react";
import { Toolbar, ToolbarButton, ToolbarSeparator } from "@ui-sdk/react/toolbar";
import { formatBars } from "@composer/desktop/shared/format-bars";
import { Button } from "@/components/ui/button";
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/menu";
import { usePreviewActions } from "@/hooks/PreviewActionsProvider";
import type { AudioClipEdits } from "@/hooks/useAudioClipEdits";
import { usePreloadTakes } from "@/hooks/usePreloadTakes";
import { useProjectStore } from "@/hooks/useProjectStore";
import {
  addLayerRequest,
  LAYER_PARTS,
  layerBarRange,
  TRY_AGAIN_REQUEST,
  type ChatRequest,
} from "@/lib/agent/chat-request";
import { clipActionBarSide } from "@/lib/editor/clip-action-bar-placement";
import {
  activeTakeFit,
  clipTakes,
  isReversedOrRepitched,
  type AudioClip,
} from "@/lib/project";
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

/** What to do next with the selected audio clip, right beside it. */
export function ClipActionBar({
  audioClipEdits,
  pixelsPerBeat,
  trackRowHeight,
  hidden,
  onChatRequest,
  onOpenDetails,
}: ClipActionBarProps) {
  const { project, selectedClip: clip, isPreviewClip, isLocked } =
    useAudioEditorSelection();
  usePreloadTakes(clip);
  const { controlsDisabled } = usePreviewActions();

  if (!clip || hidden || isPreviewClip || isLocked) return null;

  return (
    <div
      className="editor-clip-action-area"
      data-side={clipActionBarSide(clip, project.tracks, pixelsPerBeat)}
      style={{
        "--clip-left": `${clip.startBeat * pixelsPerBeat}px`,
        "--clip-right": `${(clip.startBeat + clip.durationBeats) * pixelsPerBeat}px`,
        "--clip-row-top": `${project.tracks.findIndex(({ id }) => id === clip.trackId) * trackRowHeight}px`,
        "--clip-row-height": `${trackRowHeight}px`,
      }}
    >
      <Toolbar
        aria-label={`Actions for ${clip.name}`}
        className="editor-clip-action-bar"
      >
        <AddLayerMenu
          clip={clip}
          disabled={controlsDisabled}
          onChatRequest={onChatRequest}
        />
        <ToolbarSeparator className="editor-clip-action-separator" />
        <TakeSwitcher clip={clip} />
        {clip.generationMetadata && !isReversedOrRepitched(clip) && (
          <ToolbarButton
            disabled={controlsDisabled}
            onClick={() => onChatRequest(TRY_AGAIN_REQUEST)}
            render={<Button type="button" variant="ghost" size="xs" />}
          >
            Try again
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

function TakeSwitcher({ clip }: { clip: AudioClip }) {
  const { dispatch } = useProjectStore();
  const numbers = clipTakes(clip).map(({ number }) => number);
  if (numbers.length < 2) return null;
  const playing = activeTakeFit(clip).number;
  const position = numbers.indexOf(playing);
  const switchBy = (step: number) =>
    dispatch({
      type: "SELECT_CLIP_TAKE",
      clipId: clip.id,
      takeNumber: numbers[(position + step + numbers.length) % numbers.length]!,
    });

  return (
    <>
      <ToolbarButton
        aria-label="Previous take"
        onClick={() => switchBy(-1)}
        render={<Button type="button" variant="ghost" size="icon-xs" />}
      >
        <ChevronLeft aria-hidden />
      </ToolbarButton>
      <output aria-label="Playing take" className="text-xs tabular-nums">
        Take {playing}
      </output>
      <ToolbarButton
        aria-label="Next take"
        onClick={() => switchBy(1)}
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
      <ToolbarSeparator className="editor-clip-action-separator" />
    </>
  );
}

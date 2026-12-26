"use client";

import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  type MenuController,
} from "@composer/ui/components/menu";
import {
  CLIP_CONTEXT_MENU_RESET_COLOR,
  runClipContextMenuAction,
  type ClipContextMenuHandlers,
  type ClipContextMenuPayload,
} from "@/lib/editor/clip-context-menu-actions";
import type { ArrangementClipCommands } from "@/hooks/useArrangementClipCommands";
import type { AudioClipEdits } from "@/hooks/useAudioClipEdits";
import type { AudioClip, Track } from "@composer/song";
import { ClipContextMenuAudioGroup } from "./ClipContextMenuAudioGroup";
import { ClipContextMenuColorGroup } from "./ClipContextMenuColorGroup";
import { ClipContextMenuEditGroup } from "./ClipContextMenuEditGroup";

export type ClipContextMenuState = ClipContextMenuPayload;

export type ClipContextMenuProps = ClipContextMenuHandlers & {
  controller: MenuController<ClipContextMenuState>;
  tracks: readonly Track[];
  commands: ArrangementClipCommands;
  audioClipEdits: AudioClipEdits;
};

function editableAudioClip(
  tracks: readonly Track[],
  { trackId, clipId }: ClipContextMenuPayload,
): AudioClip | undefined {
  const track = tracks.find(({ id }) => id === trackId);
  if (track?.kind !== "audio") return undefined;
  return track.clips.find(({ id, locked }) => id === clipId && !locked);
}

export function ClipContextMenu({
  controller,
  tracks,
  commands,
  audioClipEdits,
  onSetColor,
  onResetColor,
}: ClipContextMenuProps) {
  const handlers: ClipContextMenuHandlers = { onSetColor, onResetColor };

  const handleAction = (value: string) => {
    const payload = controller.getPayload();
    if (!payload) return;
    runClipContextMenuAction(value, payload, handlers);
  };

  return (
    <Menu controller={controller} onAction={handleAction}>
      <MenuContent<ClipContextMenuState>
        side="bottom"
        align="start"
        sideOffset={2}
        collisionPadding={8}
        className="min-w-52"
        aria-label="Clip actions"
        onContextMenu={(event) => event.preventDefault()}
      >
        {(state) => {
          if (!state.payload) return null;
          const audioClip = editableAudioClip(tracks, state.payload);
          return (
            <>
              <ClipContextMenuEditGroup commands={commands} />
              {audioClip && (
                <ClipContextMenuAudioGroup clip={audioClip} edits={audioClipEdits} />
              )}
              <ClipContextMenuColorGroup />
              <MenuSeparator />
              <MenuItem value={CLIP_CONTEXT_MENU_RESET_COLOR} compact>
                Reset to default
              </MenuItem>
            </>
          );
        }}
      </MenuContent>
    </Menu>
  );
}

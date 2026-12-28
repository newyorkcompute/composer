"use client";

import { MenuGroup, MenuItem, MenuSeparator } from "@composer/ui/components/menu";
import type { ArrangementClipCommands } from "@/hooks/useArrangementClipCommands";

/** Acts on every selected clip. Opening the menu selects the clip under it. */
export function ClipContextMenuEditGroup({
  commands,
}: {
  commands: ArrangementClipCommands;
}) {
  return (
    <>
      <MenuGroup>
        <MenuItem
          value="cut"
          shortcut="mod+x"
          compact
          disabled={!commands.canDelete}
          onSelect={commands.cut}
        >
          Cut
        </MenuItem>
        <MenuItem
          value="copy"
          shortcut="mod+c"
          compact
          disabled={!commands.canCopy}
          onSelect={commands.copy}
        >
          Copy
        </MenuItem>
        <MenuItem
          value="paste"
          shortcut="mod+v"
          compact
          disabled={!commands.canPaste}
          onSelect={() => commands.paste()}
        >
          Paste at playhead
        </MenuItem>
        <MenuItem
          value="duplicate"
          shortcut="mod+d"
          compact
          disabled={!commands.canDuplicate}
          onSelect={commands.duplicate}
        >
          Duplicate
        </MenuItem>
        <MenuItem
          value="split"
          shortcut="mod+e"
          compact
          disabled={!commands.canSplit}
          onSelect={commands.split}
        >
          Split at playhead
        </MenuItem>
        <MenuItem
          value="join"
          shortcut="mod+j"
          compact
          disabled={!commands.canJoin}
          onSelect={commands.join}
        >
          Join clips
        </MenuItem>
        <MenuItem
          value="delete"
          shortcut="backspace"
          compact
          disabled={!commands.canDelete}
          onSelect={commands.deleteClips}
        >
          Delete
        </MenuItem>
      </MenuGroup>
      <MenuSeparator />
    </>
  );
}

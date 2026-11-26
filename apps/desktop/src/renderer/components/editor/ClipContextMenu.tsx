"use client";

import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  type MenuController,
} from "@/components/ui/menu";
import {
  CLIP_CONTEXT_MENU_RESET_COLOR,
  runClipContextMenuAction,
  type ClipContextMenuHandlers,
  type ClipContextMenuPayload,
} from "@/lib/editor/clip-context-menu-actions";
import { ClipContextMenuColorGroup } from "./ClipContextMenuColorGroup";

export type ClipContextMenuState = ClipContextMenuPayload;

export type ClipContextMenuProps = ClipContextMenuHandlers & {
  controller: MenuController<ClipContextMenuState>;
};

export function ClipContextMenu({
  controller,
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
        className="min-w-40"
        aria-label="Clip actions"
        onContextMenu={(event) => event.preventDefault()}
      >
        {(state) =>
          state.payload ? (
            <>
              <ClipContextMenuColorGroup />
              <MenuSeparator />
              <MenuItem value={CLIP_CONTEXT_MENU_RESET_COLOR} compact>
                Reset to default
              </MenuItem>
            </>
          ) : null
        }
      </MenuContent>
    </Menu>
  );
}
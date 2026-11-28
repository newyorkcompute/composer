"use client";

import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  type MenuController,
} from "@/components/ui/menu";
import {
  CLIP_CONTEXT_MENU_COLLAPSE_TAKES,
  CLIP_CONTEXT_MENU_EXPAND_TAKES,
  CLIP_CONTEXT_MENU_RESET_COLOR,
  CLIP_CONTEXT_MENU_SET_ACTIVE_TAKE,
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
  onSetTakeFolderExpanded,
  onSetTakeFolderActiveTake,
}: ClipContextMenuProps) {
  const handlers: ClipContextMenuHandlers = {
    onSetColor,
    onResetColor,
    onSetTakeFolderExpanded,
    onSetTakeFolderActiveTake,
  };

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
              {state.payload.folderId ? (
                <>
                  {state.payload.folderExpanded ? (
                    <MenuItem value={CLIP_CONTEXT_MENU_COLLAPSE_TAKES} compact>
                      Collapse takes
                    </MenuItem>
                  ) : (
                    <MenuItem value={CLIP_CONTEXT_MENU_EXPAND_TAKES} compact>
                      Expand takes
                    </MenuItem>
                  )}
                  {state.payload.isActiveTake === false ? (
                    <MenuItem value={CLIP_CONTEXT_MENU_SET_ACTIVE_TAKE} compact>
                      Set as active take
                    </MenuItem>
                  ) : null}
                  <MenuSeparator />
                </>
              ) : null}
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
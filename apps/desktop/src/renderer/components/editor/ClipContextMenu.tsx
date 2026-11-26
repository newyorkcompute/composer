"use client";

import { Palette } from "lucide-react";

import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  type MenuController,
} from "@/components/ui/menu";
import { CLIP_COLOR_SWATCHES } from "@/lib/editor/clip-color";
import type { ClipId, TrackId } from "@/lib/project";

export type ClipContextMenuState = {
  trackId: TrackId;
  clipId: ClipId;
};

export type ClipContextMenuProps = {
  controller: MenuController<ClipContextMenuState>;
  onSetColor: (trackId: TrackId, clipId: ClipId, color: string) => void;
  onResetColor: (trackId: TrackId, clipId: ClipId) => void;
};

export function ClipContextMenu({
  controller,
  onSetColor,
  onResetColor,
}: ClipContextMenuProps) {
  const handleAction = (value: string) => {
    const payload = controller.getPayload();
    if (!payload) return;
    if (value === "reset-color") {
      onResetColor(payload.trackId, payload.clipId);
      return;
    }
    if (value.startsWith("color:")) {
      onSetColor(payload.trackId, payload.clipId, value.slice("color:".length));
    }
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
              <MenuGroup>
                <MenuGroupLabel variant="caption">
                  <Palette size={12} aria-hidden />
                  Color
                </MenuGroupLabel>
                <div className="grid grid-cols-4 gap-1 px-1.5 pb-1.5">
                  {CLIP_COLOR_SWATCHES.map((color) => (
                    <MenuItem
                      key={color}
                      value={`color:${color}`}
                      label={`Set clip color ${color}`}
                      aria-label={`Set clip color ${color}`}
                      swatch={color}
                    >
                      <span className="sr-only">Set clip color {color}</span>
                    </MenuItem>
                  ))}
                </div>
              </MenuGroup>
              <MenuSeparator />
              <MenuItem value="reset-color" compact>
                Reset to default
              </MenuItem>
            </>
          ) : null
        }
      </MenuContent>
    </Menu>
  );
}

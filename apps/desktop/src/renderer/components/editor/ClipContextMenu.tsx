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
                <MenuGroupLabel className="flex items-center gap-1.5 px-2 py-1 text-[0.6875rem] font-medium text-muted-foreground">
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
                      className="h-5 min-h-0 justify-center rounded-[3px] border border-white/20 p-0 data-highlighted:ring-2 data-highlighted:ring-ring data-highlighted:ring-offset-1 data-highlighted:ring-offset-popover"
                      style={{ backgroundColor: color }}
                    >
                      <span className="sr-only">Set clip color {color}</span>
                    </MenuItem>
                  ))}
                </div>
              </MenuGroup>
              <MenuSeparator />
              <MenuItem value="reset-color" className="py-1.5">
                Reset to default
              </MenuItem>
            </>
          ) : null
        }
      </MenuContent>
    </Menu>
  );
}

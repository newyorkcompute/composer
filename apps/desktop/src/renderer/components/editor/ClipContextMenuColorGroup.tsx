"use client";

import { Palette } from "lucide-react";

import {
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
} from "@composer/ui/components/menu";
import { CLIP_COLOR_SWATCHES } from "@/lib/editor/clip-color";
import type { ClipContextMenuColorAction } from "@/lib/editor/clip-context-menu-actions";

export function ClipContextMenuColorGroup() {
  return (
    <MenuGroup>
      <MenuGroupLabel variant="caption">
        <Palette size={12} aria-hidden />
        Color
      </MenuGroupLabel>
      <div className="grid grid-cols-4 gap-1 px-1.5 pb-1.5">
        {CLIP_COLOR_SWATCHES.map((color) => {
          const value: ClipContextMenuColorAction = `color:${color}`;
          return (
            <MenuItem
              key={color}
              value={value}
              label={`Set clip color ${color}`}
              aria-label={`Set clip color ${color}`}
              swatch={color}
            >
              <span className="sr-only">Set clip color {color}</span>
            </MenuItem>
          );
        })}
      </div>
    </MenuGroup>
  );
}
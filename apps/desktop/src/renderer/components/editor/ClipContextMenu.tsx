"use client";

import { createPortal } from "react-dom";
import { Palette } from "lucide-react";

import { CLIP_COLOR_SWATCHES } from "@/lib/editor/clip-color";
import type { ClipId, TrackId } from "@/lib/project";

export type ClipContextMenuState = {
  trackId: TrackId;
  clipId: ClipId;
  x: number;
  y: number;
};

export type ClipContextMenuProps = {
  menu: ClipContextMenuState;
  onClose: () => void;
  onSetColor: (color: string) => void;
  onResetColor: () => void;
};

export function ClipContextMenu({
  menu,
  onClose,
  onSetColor,
  onResetColor,
}: ClipContextMenuProps) {
  return createPortal(
    <div
      className="editor-section-menu editor-clip-menu"
      style={{ left: menu.x, top: menu.y }}
      role="menu"
      aria-label="Clip actions"
      onPointerDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div className="editor-section-menu-label">
        <Palette size={12} />
        Color
      </div>
      <div className="editor-section-color-grid">
        {CLIP_COLOR_SWATCHES.map((color) => (
          <button
            key={color}
            type="button"
            className="editor-section-color"
            role="menuitem"
            style={{ backgroundColor: color }}
            onClick={() => {
              onSetColor(color);
              onClose();
            }}
            aria-label={`Set clip color ${color}`}
          />
        ))}
      </div>
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onResetColor();
          onClose();
        }}
      >
        Reset to default
      </button>
    </div>,
    document.body,
  );
}
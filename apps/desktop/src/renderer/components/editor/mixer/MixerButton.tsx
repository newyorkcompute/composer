"use client";

import { SlidersVertical } from "lucide-react";
import { Button } from "@composer/ui/components/button";
import { MIXER_SHORTCUT } from "@/lib/editor/shortcut-list";

/** Opens and closes the mixer from below the arrangement. */
export function MixerButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <div className="editor-mixer-button">
      <Button
        type="button"
        variant={open ? "secondary" : "ghost"}
        size="xs"
        onClick={onToggle}
        aria-pressed={open}
        aria-label="Mixer"
        title={`${open ? "Hide the mixer" : "Show the mixer"} (${MIXER_SHORTCUT})`}
      >
        <SlidersVertical size={14} aria-hidden />
        <span className="editor-mixer-button-label">Mixer</span>
      </Button>
    </div>
  );
}

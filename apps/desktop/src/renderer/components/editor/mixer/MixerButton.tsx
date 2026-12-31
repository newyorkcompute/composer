"use client";

import { SlidersVertical } from "lucide-react";
import { Button } from "@composer/ui/components/button";
import { MIXER_SHORTCUT } from "@/lib/editor/shortcut-list";

/** Opens and closes the mixer from below the arrangement. */
export function MixerButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <Button
      type="button"
      variant={open ? "secondary" : "ghost"}
      size="xs"
      onClick={onToggle}
      aria-pressed={open}
      title={`${open ? "Hide the mixer" : "Show the mixer"} (${MIXER_SHORTCUT})`}
    >
      <SlidersVertical size={14} aria-hidden />
      Mixer
    </Button>
  );
}

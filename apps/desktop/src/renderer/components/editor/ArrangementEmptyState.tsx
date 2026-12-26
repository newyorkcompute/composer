"use client";

import { FileAudio } from "lucide-react";
import { Button } from "@composer/ui/components/button";
import { useProjectContent } from "@/hooks/useProjectStore";

/** The first step, centered over the visible part of an empty arrangement. */
export function ArrangementEmptyState({
  onImportAudio,
}: {
  onImportAudio: () => void | Promise<void>;
}) {
  const { project } = useProjectContent();
  if (project.tracks.length > 0) return null;
  return (
    <div className="editor-arrangement-empty">
      <strong>Drop in audio</strong>
      <span>
        Drag a loop, song or recording here. Your first loop sets the tempo, and later
        loops follow it. You can also ask Composer to make a sound.
      </span>
      <Button type="button" variant="outline" size="sm" onClick={() => void onImportAudio()}>
        <FileAudio size={14} aria-hidden />
        Choose a file…
      </Button>
    </div>
  );
}

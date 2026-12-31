"use client";

import { useEffect, useState } from "react";
import { FileAudio, FolderOpen } from "lucide-react";
import { Button } from "@composer/ui/components/button";
import { useProjectContent, useProjectStoreMeta } from "@/hooks/useProjectStore";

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
      <div>
        <Button type="button" variant="secondary" size="sm" onClick={() => void onImportAudio()}>
          <FileAudio size={14} aria-hidden />
          Choose a file…
        </Button>
        <OpenLastSong />
      </div>
    </div>
  );
}

/** Composer starts with an empty song, so this is the way back to the one before. */
function OpenLastSong() {
  const { openLastProject, projectGeneration } = useProjectStoreMeta();
  const [name, setName] = useState<string | null>(null);

  useEffect(() => {
    void window.composer.projects.getLastName().then(setName);
  }, [projectGeneration]);

  if (name === null) return null;
  return (
    <Button type="button" variant="secondary" size="sm" onClick={() => void openLastProject()}>
      <FolderOpen size={14} aria-hidden />
      <span>Open “{name}”</span>
    </Button>
  );
}

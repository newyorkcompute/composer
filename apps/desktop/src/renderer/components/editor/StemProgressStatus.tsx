"use client";

import { Button } from "@composer/ui/components/button";
import { cancelTrackedMusicRequest } from "@/lib/music/music-request-tracker";
import { stemProgressLabel, useStemProgress } from "@/lib/stems/stem-progress";

/** How far splitting stems has come, whether a button or the chat started it. */
export function StemProgressLabel() {
  const progress = useStemProgress();
  return (
    progress && (
      <span className="editor-arrangement-problem tabular-nums">{stemProgressLabel(progress)}</span>
    )
  );
}

/** The progress with a way to stop it, whatever else is selected or open by now. */
export function StemProgressStatus() {
  const progress = useStemProgress();
  return (
    progress && (
      <>
        <StemProgressLabel />
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => cancelTrackedMusicRequest(progress.requestId)}
        >
          Stop splitting
        </Button>
      </>
    )
  );
}

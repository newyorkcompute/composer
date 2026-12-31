"use client";

import { Button } from "@composer/ui/components/button";
import { cn } from "@composer/ui/lib/utils";
import { cancelTrackedMusicRequest } from "@/lib/music/music-request-tracker";
import { stopStemModelDownload } from "@/lib/stems/stem-model-download";
import { stemProgressLabel, useStemProgress } from "@/lib/stems/stem-progress";

/** How far splitting stems has come, whether a button or the chat started it. */
export function StemProgressLabel({ short = false }: { short?: boolean }) {
  const label = stemProgressLabel(useStemProgress());
  return (
    label && (
      <span
        className={cn(
          "editor-arrangement-problem tabular-nums",
          short && "editor-stem-progress",
        )}
        title={short ? label.full : undefined}
      >
        {short ? label.short : label.full}
      </span>
    )
  );
}

/** The same for a step of the chat, which doesn't wait for a download in the background. */
export function StemSplitLabel() {
  return useStemProgress().split && <StemProgressLabel />;
}

/** The progress with a way to stop it, whatever else is selected or open by now. */
export function StemProgressStatus() {
  const { split, download } = useStemProgress();
  const isDownloading = download !== null;
  return (
    (split || isDownloading) && (
      <>
        <StemProgressLabel short />
        <Button
          type="button"
          variant="secondary"
          size="sm"
          aria-label={isDownloading ? "Stop download" : "Stop splitting"}
          onClick={() => {
            if (isDownloading) stopStemModelDownload();
            else if (split) cancelTrackedMusicRequest(split.requestId);
          }}
        >
          Stop
        </Button>
      </>
    )
  );
}

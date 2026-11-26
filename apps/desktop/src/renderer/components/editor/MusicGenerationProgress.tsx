"use client";

import { Marker, MarkerContent } from "@/components/ui/marker";
import {
  formatMusicProgressLabel,
  useMusicGenerationProgress,
} from "@/hooks/useMusicGenerationProgress";
export function MusicGenerationProgressMarker() {
  const progress = useMusicGenerationProgress();
  const label = formatMusicProgressLabel(progress);

  if (!label) {
    return null;
  }

  return (
    <Marker caption>
      <MarkerContent shimmer={progress?.phase !== "complete"}>
        {label}
      </MarkerContent>
    </Marker>
  );
}

"use client";

import { Marker, MarkerContent } from "@/components/ui/marker";
import {
  formatMusicProgressLabel,
  useMusicGenerationProgress,
} from "@/hooks/useMusicGenerationProgress";
import { cn } from "@/lib/utils";

export function MusicGenerationProgressMarker() {
  const progress = useMusicGenerationProgress();
  const label = formatMusicProgressLabel(progress);

  if (!label) {
    return null;
  }

  return (
    <Marker className="text-xs">
      <MarkerContent className={cn(progress?.phase !== "complete" && "shimmer")}>
        {label}
      </MarkerContent>
    </Marker>
  );
}

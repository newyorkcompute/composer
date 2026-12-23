import type { AudioClip, BarRange } from "@/lib/project";
import { sourceDurationForAudioClip } from "@/lib/project/clip-loop";
import { isReversedOrRepitched } from "@/lib/project/clip-reverse";
import {
  mapInpaintSelectionToSourceRangeMs,
  resolveInpaintBarRangeForClip,
  type InpaintClipContext,
} from "@composer/desktop/shared/music-inpaint-range";

export function toInpaintClipContext(clip: AudioClip): InpaintClipContext {
  return {
    clipId: clip.id,
    trackId: clip.trackId,
    startBeat: clip.startBeat,
    durationBeats: sourceDurationForAudioClip(clip),
    sourceOffsetBeats: clip.sourceOffsetBeats ?? 0,
    ...(clip.alignment?.mode === "stretch"
      ? { sourceSecondsPerBeat: clip.alignment.sourceSecondsPerBeat }
      : {}),
  };
}

export function resolveInpaintTargetForClip(input: {
  clip: AudioClip;
  tempoBpm: number;
  beatsPerBar: number;
  selectionBarRange: BarRange | null;
}): { barRange: BarRange } | null {
  const clipContext = toInpaintClipContext(input.clip);
  const barRange = resolveInpaintBarRangeForClip(
    clipContext,
    input.beatsPerBar,
    input.selectionBarRange,
  );
  if (barRange.endBar <= barRange.startBar) {
    return null;
  }

  const mapped = mapInpaintSelectionToSourceRangeMs(clipContext, {
    tempoBpm: input.tempoBpm,
    beatsPerBar: input.beatsPerBar,
    barRange,
  });
  if (!mapped.ok) {
    return null;
  }

  return { barRange };
}

export function isGeneratedInpaintEligibleClip(clip: AudioClip): boolean {
  return clip.generationMetadata != null && !isReversedOrRepitched(clip);
}

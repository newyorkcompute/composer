import {
  MAX_CONDITIONING_REFERENCE_RANGE_MS,
  MIN_CONDITIONING_REFERENCE_RANGE_MS,
} from "./music-reference-conditioning-constants";
import {
  computeInpaintSourceWindowMs,
  resolveInpaintBarRangeForClip,
  sourceMsPerBeat,
  type InpaintClipContext,
  type InpaintMillisecondRange,
  type InpaintTimelineContext,
} from "./music-inpaint-range";

export interface ReferenceConditioningMappedRange {
  sourceWindowMs: InpaintMillisecondRange;
  referenceRangeMs: InpaintMillisecondRange;
}

export interface MapReferenceConditioningSourceRangeResult {
  ok: true;
  range: ReferenceConditioningMappedRange;
}

export interface MapReferenceConditioningSourceRangeError {
  ok: false;
  code:
    | "clip-not-found"
    | "not-audio-clip"
    | "no-overlap"
    | "partial-overlap"
    | "range-too-short"
    | "range-too-long"
    | "invalid-tempo";
  message: string;
}

export type MapReferenceConditioningSourceRangeOutcome =
  | MapReferenceConditioningSourceRangeResult
  | MapReferenceConditioningSourceRangeError;

function clampMs(value: number): number {
  return Math.max(0, Math.floor(value));
}

export { resolveInpaintBarRangeForClip as resolveReferenceConditioningBarRangeForClip };

/**
 * Maps a timeline bar selection overlapping one audio clip to absolute source
 * milliseconds for conditioning reference using tempo, clip placement, and
 * sourceOffsetBeats.
 */
export function mapReferenceConditioningSelectionToSourceRangeMs(
  clip: InpaintClipContext,
  timeline: InpaintTimelineContext,
): MapReferenceConditioningSourceRangeOutcome {
  if (!Number.isFinite(timeline.tempoBpm) || timeline.tempoBpm <= 0) {
    return { ok: false, code: "invalid-tempo", message: "Project tempo is invalid." };
  }

  const beatsPerBar = timeline.beatsPerBar;
  const selectionStartBeat = timeline.barRange.startBar * beatsPerBar;
  const selectionEndBeat = timeline.barRange.endBar * beatsPerBar;
  const clipStartBeat = clip.startBeat;
  const clipEndBeat = clip.startBeat + clip.durationBeats;

  if (selectionEndBeat <= clipStartBeat || selectionStartBeat >= clipEndBeat) {
    return {
      ok: false,
      code: "no-overlap",
      message: "The selected bar range does not overlap the audio clip.",
    };
  }

  if (selectionStartBeat < clipStartBeat || selectionEndBeat > clipEndBeat) {
    return {
      ok: false,
      code: "partial-overlap",
      message:
        "The selected bar range must lie fully inside one audio clip for reference conditioning.",
    };
  }

  const msPerBeat = sourceMsPerBeat(clip, timeline.tempoBpm);
  const sourceWindowMs = computeInpaintSourceWindowMs(clip, timeline.tempoBpm);
  const clipLocalStartBeat = selectionStartBeat - clipStartBeat;
  const clipLocalEndBeat = selectionEndBeat - clipStartBeat;
  const referenceStartMs = clampMs(
    (clip.sourceOffsetBeats + clipLocalStartBeat) * msPerBeat,
  );
  const referenceEndMs = clampMs(
    (clip.sourceOffsetBeats + clipLocalEndBeat) * msPerBeat,
  );
  const referenceDurationMs = referenceEndMs - referenceStartMs;

  if (referenceDurationMs < MIN_CONDITIONING_REFERENCE_RANGE_MS) {
    return {
      ok: false,
      code: "range-too-short",
      message: `Selected reference range must cover at least ${MIN_CONDITIONING_REFERENCE_RANGE_MS}ms of source audio.`,
    };
  }

  if (referenceDurationMs > MAX_CONDITIONING_REFERENCE_RANGE_MS) {
    return {
      ok: false,
      code: "range-too-long",
      message: `Selected reference range must be at most ${MAX_CONDITIONING_REFERENCE_RANGE_MS / 1000} seconds of source audio.`,
    };
  }

  if (
    referenceStartMs < sourceWindowMs.startMs ||
    referenceEndMs > sourceWindowMs.endMs
  ) {
    return {
      ok: false,
      code: "partial-overlap",
      message: "Reference range exceeds the clip source window.",
    };
  }

  return {
    ok: true,
    range: {
      sourceWindowMs,
      referenceRangeMs: { startMs: referenceStartMs, endMs: referenceEndMs },
    },
  };
}

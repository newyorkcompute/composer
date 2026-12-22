import {
  MIN_AUDIO_REFERENCE_RANGE_MS,
  MIN_INPAINT_REPLACEMENT_MS,
} from "./music-inpaint-constants";

export interface InpaintClipContext {
  clipId: string;
  trackId: string;
  startBeat: number;
  /** One loop pass when the clip repeats. */
  durationBeats: number;
  sourceOffsetBeats: number;
  /** Set for time-stretched clips, whose source runs at its own tempo. */
  sourceSecondsPerBeat?: number;
}

export interface InpaintTimelineContext {
  tempoBpm: number;
  beatsPerBar: number;
  barRange: { startBar: number; endBar: number };
}

export interface InpaintMillisecondRange {
  startMs: number;
  endMs: number;
}

export interface InpaintMappedSourceRange {
  sourceWindowMs: InpaintMillisecondRange;
  replaceRangeMs: InpaintMillisecondRange;
}

export interface MapInpaintSourceRangeResult {
  ok: true;
  range: InpaintMappedSourceRange;
}

export interface MapInpaintSourceRangeError {
  ok: false;
  code:
    | "clip-not-found"
    | "not-audio-clip"
    | "no-overlap"
    | "partial-overlap"
    | "range-too-short"
    | "reference-slice-too-short"
    | "invalid-tempo";
  message: string;
}

export type MapInpaintSourceRangeOutcome =
  | MapInpaintSourceRangeResult
  | MapInpaintSourceRangeError;

function clampMs(value: number): number {
  return Math.max(0, Math.floor(value));
}

export function sourceMsPerBeat(
  clip: Pick<InpaintClipContext, "sourceSecondsPerBeat">,
  tempoBpm: number,
): number {
  return clip.sourceSecondsPerBeat === undefined
    ? 60_000 / tempoBpm
    : clip.sourceSecondsPerBeat * 1000;
}

export function computeInpaintSourceWindowMs(
  clip: Pick<
    InpaintClipContext,
    "sourceOffsetBeats" | "durationBeats" | "sourceSecondsPerBeat"
  >,
  tempoBpm: number,
): InpaintMillisecondRange {
  const msPerBeat = sourceMsPerBeat(clip, tempoBpm);
  const windowStartMs = clampMs(clip.sourceOffsetBeats * msPerBeat);
  const windowEndMs = clampMs(
    (clip.sourceOffsetBeats + clip.durationBeats) * msPerBeat,
  );
  return { startMs: windowStartMs, endMs: windowEndMs };
}

/**
 * Chooses the largest whole-bar range fully inside the clip. Uses ceil for the
 * start bar and floor for the end bar so partial edge bars are never selected.
 */
export function resolveInpaintBarRangeForClip(
  clip: InpaintClipContext,
  beatsPerBar: number,
  selectionBarRange: { startBar: number; endBar: number } | null,
): { startBar: number; endBar: number } {
  const clipStartBeat = clip.startBeat;
  const clipEndBeat = clip.startBeat + clip.durationBeats;
  const clipStartBar = Math.ceil(clipStartBeat / beatsPerBar);
  const clipEndBar = Math.floor(clipEndBeat / beatsPerBar);

  if (
    selectionBarRange &&
    selectionBarRange.endBar > selectionBarRange.startBar &&
    selectionBarRange.startBar * beatsPerBar >= clipStartBeat &&
    selectionBarRange.endBar * beatsPerBar <= clipEndBeat
  ) {
    return selectionBarRange;
  }

  return { startBar: clipStartBar, endBar: clipEndBar };
}

function validateReferenceSlice(
  windowStartMs: number,
  windowEndMs: number,
  replaceStartMs: number,
  replaceEndMs: number,
): MapInpaintSourceRangeError | null {
  const prefixLength = replaceStartMs - windowStartMs;
  if (prefixLength > 0 && prefixLength < MIN_AUDIO_REFERENCE_RANGE_MS) {
    return {
      ok: false,
      code: "reference-slice-too-short",
      message:
        "The audio before the selected range is too short to preserve unchanged. Select a range closer to the clip start or regenerate the full clip.",
    };
  }

  const suffixLength = windowEndMs - replaceEndMs;
  if (suffixLength > 0 && suffixLength < MIN_AUDIO_REFERENCE_RANGE_MS) {
    return {
      ok: false,
      code: "reference-slice-too-short",
      message:
        "The audio after the selected range is too short to preserve unchanged. Select a range closer to the clip end or regenerate the full clip.",
    };
  }

  return null;
}

/**
 * Maps a timeline bar selection overlapping one audio clip to absolute source
 * milliseconds using tempo, clip placement, and sourceOffsetBeats.
 */
export function mapInpaintSelectionToSourceRangeMs(
  clip: InpaintClipContext,
  timeline: InpaintTimelineContext,
): MapInpaintSourceRangeOutcome {
  if (!Number.isFinite(timeline.tempoBpm) || timeline.tempoBpm <= 0) {
    return { ok: false, code: "invalid-tempo", message: "Project tempo is invalid." };
  }

  const beatsPerBar = timeline.beatsPerBar;
  const selectionStartBeat =
    timeline.barRange.startBar * beatsPerBar;
  const selectionEndBeat = timeline.barRange.endBar * beatsPerBar;
  const clipStartBeat = clip.startBeat;
  const clipEndBeat = clip.startBeat + clip.durationBeats;

  if (selectionEndBeat <= clipStartBeat || selectionStartBeat >= clipEndBeat) {
    return {
      ok: false,
      code: "no-overlap",
      message: "The selected bar range does not overlap the audio clip. If the clip loops, select bars in its first pass.",
    };
  }

  if (
    selectionStartBeat < clipStartBeat ||
    selectionEndBeat > clipEndBeat
  ) {
    return {
      ok: false,
      code: "partial-overlap",
      message:
        "The selected bar range must lie fully inside one audio clip for inpainting. If the clip loops, select bars in its first pass.",
    };
  }

  const msPerBeat = sourceMsPerBeat(clip, timeline.tempoBpm);
  const sourceWindowMs = computeInpaintSourceWindowMs(clip, timeline.tempoBpm);
  const clipLocalStartBeat = selectionStartBeat - clipStartBeat;
  const clipLocalEndBeat = selectionEndBeat - clipStartBeat;
  const replaceStartMs = clampMs(
    (clip.sourceOffsetBeats + clipLocalStartBeat) * msPerBeat,
  );
  const replaceEndMs = clampMs(
    (clip.sourceOffsetBeats + clipLocalEndBeat) * msPerBeat,
  );

  if (replaceEndMs - replaceStartMs < MIN_INPAINT_REPLACEMENT_MS) {
    return {
      ok: false,
      code: "range-too-short",
      message: `Selected range must cover at least ${MIN_INPAINT_REPLACEMENT_MS / 1000} seconds of source audio.`,
    };
  }

  if (
    replaceStartMs < sourceWindowMs.startMs ||
    replaceEndMs > sourceWindowMs.endMs
  ) {
    return {
      ok: false,
      code: "partial-overlap",
      message: "Replacement range exceeds the clip source window.",
    };
  }

  const referenceError = validateReferenceSlice(
    sourceWindowMs.startMs,
    sourceWindowMs.endMs,
    replaceStartMs,
    replaceEndMs,
  );
  if (referenceError) {
    return referenceError;
  }

  return {
    ok: true,
    range: {
      sourceWindowMs,
      replaceRangeMs: { startMs: replaceStartMs, endMs: replaceEndMs },
    },
  };
}

import type { AudioAnalysisResult } from "@composer/desktop/shared/audio-analysis-schema";
import { transposeNoteName } from "@composer/desktop/shared/music-theory";
import {
  forwardSourceOffsetBeats,
  type AudioClip,
  type BarRange,
} from "@/lib/project";

export const MIN_ANALYSIS_DURATION_SECONDS = 0.05;

export interface AudioAnalysisClipContext {
  clipId: string;
  startBeat: number;
  durationBeats: number;
  sourceOffsetBeats: number;
  /** Bars of a reversed clip cover its file from right to left. */
  isReversed?: boolean;
  /** Set for tempo-matched clips, whose beats do not follow the project tempo. */
  sourceSecondsPerBeat?: number;
}

export interface AudioAnalysisTimelineContext {
  tempoBpm: number;
  beatsPerBar: number;
  barRange?: BarRange | null;
}

export interface MappedAudioSourceRange {
  startSeconds: number;
  endSeconds: number;
  durationSeconds: number;
}

export interface MapAudioAnalysisRangeResult {
  ok: true;
  range: MappedAudioSourceRange;
  usedBarRange: BarRange | null;
}

export interface MapAudioAnalysisRangeError {
  ok: false;
  code:
    | "invalid-tempo"
    | "no-overlap"
    | "partial-overlap"
    | "range-too-short"
    | "invalid-clip";
  message: string;
}

export type MapAudioAnalysisRangeOutcome =
  | MapAudioAnalysisRangeResult
  | MapAudioAnalysisRangeError;

function clampMs(value: number): number {
  return Math.max(0, value);
}

function sourceMsPerBeat(
  clip: Pick<AudioAnalysisClipContext, "sourceSecondsPerBeat">,
  tempoBpm: number,
): number {
  return clip.sourceSecondsPerBeat !== undefined
    ? clip.sourceSecondsPerBeat * 1000
    : 60_000 / tempoBpm;
}

/** The parts of a clip that decide which stretch of its file gets analyzed. */
export function audioAnalysisClipContext(clip: AudioClip): AudioAnalysisClipContext {
  return {
    clipId: clip.id,
    startBeat: clip.startBeat,
    durationBeats: clip.durationBeats,
    sourceOffsetBeats: forwardSourceOffsetBeats(clip),
    ...(clip.reversedFromBeats === undefined ? {} : { isReversed: true }),
    ...(clip.alignment?.mode === "stretch"
      ? { sourceSecondsPerBeat: clip.alignment.sourceSecondsPerBeat }
      : {}),
  };
}

/** Files are analyzed as recorded, so the key of a repitched clip has to be moved. */
export function analysisAsPlayed(
  result: AudioAnalysisResult,
  clip: AudioClip,
): AudioAnalysisResult {
  const { key } = result;
  if (key.kind !== "estimated" || !clip.pitchSemitones) return result;
  return {
    ...result,
    key: {
      ...key,
      pitchClass: transposeNoteName(key.pitchClass, clip.pitchSemitones),
    },
  };
}

export function computeClipSourceWindowSeconds(
  clip: Pick<AudioAnalysisClipContext, "sourceOffsetBeats" | "durationBeats" | "sourceSecondsPerBeat">,
  tempoBpm: number,
): MappedAudioSourceRange {
  const msPerBeat = sourceMsPerBeat(clip, tempoBpm);
  const startSeconds = clampMs(clip.sourceOffsetBeats * msPerBeat) / 1000;
  const endSeconds =
    clampMs((clip.sourceOffsetBeats + clip.durationBeats) * msPerBeat) / 1000;
  return {
    startSeconds,
    endSeconds,
    durationSeconds: Math.max(0, endSeconds - startSeconds),
  };
}

/**
 * Maps a timeline bar selection (or full clip) to absolute source seconds.
 * Rejects partial overlap and ranges shorter than MIN_ANALYSIS_DURATION_SECONDS.
 */
export function mapAudioAnalysisSourceRange(
  clip: AudioAnalysisClipContext,
  timeline: AudioAnalysisTimelineContext,
): MapAudioAnalysisRangeOutcome {
  if (!Number.isFinite(timeline.tempoBpm) || timeline.tempoBpm <= 0) {
    return { ok: false, code: "invalid-tempo", message: "Project tempo is invalid." };
  }

  if (!Number.isFinite(clip.durationBeats) || clip.durationBeats <= 0) {
    return { ok: false, code: "invalid-clip", message: "Audio clip has no duration." };
  }

  const beatsPerBar = timeline.beatsPerBar;
  const clipStartBeat = clip.startBeat;
  const clipEndBeat = clip.startBeat + clip.durationBeats;
  const sourceWindow = computeClipSourceWindowSeconds(clip, timeline.tempoBpm);

  if (sourceWindow.durationSeconds < MIN_ANALYSIS_DURATION_SECONDS) {
    return {
      ok: false,
      code: "range-too-short",
      message: "Clip source window is too short to analyze.",
    };
  }

  const barRange = timeline.barRange;
  if (!barRange || barRange.endBar <= barRange.startBar) {
    return { ok: true, range: sourceWindow, usedBarRange: null };
  }

  const selectionStartBeat = barRange.startBar * beatsPerBar;
  const selectionEndBeat = barRange.endBar * beatsPerBar;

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
        "The selected bar range must lie fully inside one audio clip for analysis.",
    };
  }

  const msPerBeat = sourceMsPerBeat(clip, timeline.tempoBpm);
  const clipLocalStartBeat = clip.isReversed
    ? clipEndBeat - selectionEndBeat
    : selectionStartBeat - clipStartBeat;
  const clipLocalEndBeat =
    clipLocalStartBeat + (selectionEndBeat - selectionStartBeat);
  const startSeconds =
    clampMs((clip.sourceOffsetBeats + clipLocalStartBeat) * msPerBeat) / 1000;
  const endSeconds =
    clampMs((clip.sourceOffsetBeats + clipLocalEndBeat) * msPerBeat) / 1000;
  const durationSeconds = Math.max(0, endSeconds - startSeconds);

  if (durationSeconds < MIN_ANALYSIS_DURATION_SECONDS) {
    return {
      ok: false,
      code: "range-too-short",
      message: "Selected range is too short to analyze.",
    };
  }

  if (
    startSeconds < sourceWindow.startSeconds ||
    endSeconds > sourceWindow.endSeconds
  ) {
    return {
      ok: false,
      code: "partial-overlap",
      message: "Analysis range exceeds the clip source window.",
    };
  }

  return {
    ok: true,
    range: { startSeconds, endSeconds, durationSeconds },
    usedBarRange: barRange,
  };
}

export function secondsToSampleRange(
  startSeconds: number,
  endSeconds: number,
  sampleRate: number,
): { startSample: number; endSample: number; sampleCount: number } {
  const startSample = Math.max(0, Math.floor(startSeconds * sampleRate));
  const endSample = Math.max(startSample, Math.ceil(endSeconds * sampleRate));
  return {
    startSample,
    endSample,
    sampleCount: Math.max(0, endSample - startSample),
  };
}

export function sliceChannelDataForRange(
  channelData: Float32Array[],
  sampleRate: number,
  range: MappedAudioSourceRange,
): Float32Array[] {
  const { startSample, endSample } = secondsToSampleRange(
    range.startSeconds,
    range.endSeconds,
    sampleRate,
  );
  return channelData.map((channel) => channel.subarray(startSample, endSample));
}

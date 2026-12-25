import { z } from "zod";

const beatSchema = z.number().finite().min(0).max(1_000_000);

/**
 * Small mismatch window before defaulting to natural length (`keep`) instead of
 * grid trim/pad. Both ms and beat drift must be within tolerance.
 */
export const ALIGNMENT_TOLERANCE_MS = 50;
export const ALIGNMENT_TOLERANCE_BEATS = 0.1;

/** Supported playback-rate bounds for pitch-preserving stretch offers and scheduling. */
export const SUPPORTED_STRETCH_PLAYBACK_RATE_MIN = 1 / 16;
export const SUPPORTED_STRETCH_PLAYBACK_RATE_MAX = 16;

export const MAX_ALIGNMENT_SOURCE_DURATION_SECONDS = 600;
export const MIN_ALIGNMENT_REQUESTED_DURATION_BEATS = 0.001;
/** Upper bound for sourceSecondsPerBeat from max source duration / min requested beats. */
export const MAX_ALIGNMENT_SOURCE_SECONDS_PER_BEAT =
  MAX_ALIGNMENT_SOURCE_DURATION_SECONDS / MIN_ALIGNMENT_REQUESTED_DURATION_BEATS;

export const audioClipAlignmentModeSchema = z.enum([
  "keep",
  "trim",
  "pad",
  "stretch",
]);

export type AudioClipAlignmentMode = z.infer<typeof audioClipAlignmentModeSchema>;

export const beatDetectionStatusSchema = z.enum([
  "unavailable",
  "low",
  "medium",
  "high",
]);

export type BeatDetectionStatus = z.infer<typeof beatDetectionStatusSchema>;

/** Minimum BPM confidence required to auto-select stretch on large mismatches. */
export const BEAT_DETECTION_HIGH_CONFIDENCE_THRESHOLD = 0.75;
export const BEAT_DETECTION_MEDIUM_CONFIDENCE_THRESHOLD = 0.45;
export const BEAT_DETECTION_MIN_TRANSIENTS_FOR_STRETCH = 4;
export const beatDetectionMethodSchema = z.literal("local-transient-bpm");

export type BeatDetectionMethod = z.infer<typeof beatDetectionMethodSchema>;

export interface BeatDetectionEvidence {
  status: BeatDetectionStatus;
  confidence?: number;
  estimatedBpm?: number;
  transientCount?: number;
  matchesProjectTempo?: boolean;
  method?: BeatDetectionMethod;
}

export const UNAVAILABLE_BEAT_DETECTION_EVIDENCE: BeatDetectionEvidence = {
  status: "unavailable",
  method: "local-transient-bpm",
};

export const audioClipAlignmentSchema = z
  .object({
    requestedDurationSeconds: z.number().finite().min(0).max(MAX_ALIGNMENT_SOURCE_DURATION_SECONDS),
    sourceDurationSeconds: z.number().finite().min(0).max(MAX_ALIGNMENT_SOURCE_DURATION_SECONDS),
    requestedDurationBeats: beatSchema.min(MIN_ALIGNMENT_REQUESTED_DURATION_BEATS),
    driftMs: z.number().finite().min(-600_000).max(600_000),
    driftBeats: z.number().finite().min(-1_000_000).max(1_000_000),
    tempoBpm: z.number().finite().min(20).max(300),
    mode: audioClipAlignmentModeSchema,
    sourceSecondsPerBeat: z
      .number()
      .finite()
      .positive()
      .max(MAX_ALIGNMENT_SOURCE_SECONDS_PER_BEAT),
    timelineClamped: z.boolean().optional(),
    beatDetectionStatus: beatDetectionStatusSchema.optional(),
    beatDetectionConfidence: z.number().finite().min(0).max(1).optional(),
    beatDetectionEstimatedBpm: z.number().finite().min(20).max(300).optional(),
    beatDetectionTransientCount: z.number().int().min(0).max(10_000).optional(),
    beatDetectionMatchesProjectTempo: z.boolean().optional(),
    beatDetectionMethod: beatDetectionMethodSchema.optional(),
  })
  .strict()
  .refine(
    (alignment) =>
      alignment.beatDetectionConfidence === undefined ||
      alignment.beatDetectionStatus !== undefined,
    {
      message: "beatDetectionConfidence requires beatDetectionStatus",
    },
  )
  .refine(
    (alignment) =>
      alignment.beatDetectionStatus === undefined ||
      alignment.beatDetectionStatus === "unavailable" ||
      alignment.beatDetectionConfidence !== undefined,
    {
      message: "beatDetectionStatus low/medium/high requires beatDetectionConfidence",
    },
  )
  .refine(
    (alignment) =>
      alignment.beatDetectionEstimatedBpm === undefined ||
      (alignment.beatDetectionStatus !== undefined &&
        alignment.beatDetectionStatus !== "unavailable"),
    {
      message: "beatDetectionEstimatedBpm requires a non-unavailable beatDetectionStatus",
    },
  )
  .refine(
    (alignment) =>
      alignment.beatDetectionMatchesProjectTempo === undefined ||
      alignment.beatDetectionStatus !== undefined,
    {
      message: "beatDetectionMatchesProjectTempo requires beatDetectionStatus",
    },
  )
  .refine(
    (alignment) =>
      alignment.beatDetectionMethod === undefined ||
      alignment.beatDetectionStatus !== undefined,
    {
      message: "beatDetectionMethod requires beatDetectionStatus",
    },
  )
  .refine(
    (alignment) => {
      const expected =
        alignment.sourceDurationSeconds / alignment.requestedDurationBeats;
      return Math.abs(alignment.sourceSecondsPerBeat - expected) <= Math.max(1e-9, expected * 1e-6);
    },
    {
      message: "sourceSecondsPerBeat must equal sourceDurationSeconds / requestedDurationBeats",
    },
  )
  .refine(
    (alignment) => {
      const expectedMs = Math.round(
        (alignment.sourceDurationSeconds - alignment.requestedDurationSeconds) * 1000,
      );
      return alignment.driftMs === expectedMs;
    },
    {
      message: "driftMs must match source minus requested duration",
    },
  )
  .refine(
    (alignment) => {
      const sourceBeatsAtTempo =
        (alignment.sourceDurationSeconds * alignment.tempoBpm) / 60;
      const expectedDriftBeats = sourceBeatsAtTempo - alignment.requestedDurationBeats;
      return Math.abs(alignment.driftBeats - expectedDriftBeats) <= 1e-6;
    },
    {
      message: "driftBeats must be consistent with source duration at tempo",
    },
  );

export type AudioClipAlignment = z.infer<typeof audioClipAlignmentSchema>;

export interface AlignmentAnalysis {
  sourceDurationBeats: number;
  requestedDurationBeats: number;
  sourceDurationSeconds: number;
  requestedDurationSeconds: number;
  driftMs: number;
  driftBeats: number;
  isWithinTolerance: boolean;
  isExact: boolean;
  isOverrun: boolean;
  isUnderrun: boolean;
}

export interface CompactBeatDetectionSummary {
  status: BeatDetectionStatus;
  confidence?: number;
  estimatedBpm?: number;
  transientCount?: number;
  matchesProjectTempo?: boolean;
  method: BeatDetectionMethod;
}

export interface CompactAlignmentSummary {
  driftMs: number;
  driftBeats: number;
  defaultMode: AudioClipAlignmentMode;
  sourceDurationBeats: number;
  requestedDurationBeats: number;
  timelineClamped?: boolean;
  choiceCount: number;
  choices: readonly AudioClipAlignmentMode[];
  beatDetection: CompactBeatDetectionSummary;
  /** True when stretch is the default take solely from high-confidence beat-detection gating. */
  autoSelectedStretch: boolean;
}

export interface AlignmentDisplayRow {
  label: string;
  value: string;
}

export function beatsToDurationSeconds(
  beats: number,
  tempoBpm: number,
): number {
  return (beats * 60) / tempoBpm;
}

export function computeSourceSecondsPerBeat(
  sourceDurationSeconds: number,
  requestedDurationBeats: number,
): number {
  if (requestedDurationBeats <= 0) {
    throw new Error("requestedDurationBeats must be positive.");
  }
  return sourceDurationSeconds / requestedDurationBeats;
}

export function stretchPlaybackRateAtTempo(
  sourceSecondsPerBeat: number,
  tempoBpm: number,
): number {
  return sourceSecondsPerBeat / beatsToDurationSeconds(1, tempoBpm);
}

export function isStretchPlaybackRateSupported(rate: number): boolean {
  return (
    Number.isFinite(rate) &&
    rate > 0 &&
    rate >= SUPPORTED_STRETCH_PLAYBACK_RATE_MIN &&
    rate <= SUPPORTED_STRETCH_PLAYBACK_RATE_MAX
  );
}

export function isStretchSupportedAtTempo(
  alignment: Pick<AudioClipAlignment, "sourceSecondsPerBeat">,
  tempoBpm: number,
): boolean {
  return isStretchPlaybackRateSupported(
    stretchPlaybackRateAtTempo(alignment.sourceSecondsPerBeat, tempoBpm),
  );
}

export function isStretchSupportedForAnalysis(
  analysis: Pick<AlignmentAnalysis, "sourceDurationSeconds" | "requestedDurationBeats">,
  tempoBpm: number,
): boolean {
  return isStretchSupportedAtTempo(
    {
      sourceSecondsPerBeat: computeSourceSecondsPerBeat(
        analysis.sourceDurationSeconds,
        analysis.requestedDurationBeats,
      ),
    },
    tempoBpm,
  );
}

/** Compare decoded source duration against the timeline bar-grid target. */
export function analyzeGridDurationDrift(input: {
  sourceDurationBeats: number;
  requestedDurationBeats: number;
  tempoBpm: number;
}): AlignmentAnalysis {
  return analyzeDurationDrift({
    ...input,
    requestedDurationSeconds: beatsToDurationSeconds(
      input.requestedDurationBeats,
      input.tempoBpm,
    ),
  });
}

export function analyzeDurationDrift(input: {
  sourceDurationBeats: number;
  requestedDurationBeats: number;
  requestedDurationSeconds: number;
  tempoBpm: number;
}): AlignmentAnalysis {
  const sourceDurationSeconds = beatsToDurationSeconds(
    input.sourceDurationBeats,
    input.tempoBpm,
  );
  const driftMs = Math.round(
    (sourceDurationSeconds - input.requestedDurationSeconds) * 1000,
  );
  const driftBeats = input.sourceDurationBeats - input.requestedDurationBeats;
  const isWithinTolerance =
    Math.abs(driftMs) <= ALIGNMENT_TOLERANCE_MS &&
    Math.abs(driftBeats) <= ALIGNMENT_TOLERANCE_BEATS;
  const isExact =
    Math.abs(driftMs) === 0 && Math.abs(driftBeats) < 1e-9;

  return {
    sourceDurationBeats: input.sourceDurationBeats,
    requestedDurationBeats: input.requestedDurationBeats,
    sourceDurationSeconds,
    requestedDurationSeconds: input.requestedDurationSeconds,
    driftMs,
    driftBeats,
    isWithinTolerance,
    isExact,
    isOverrun: driftBeats > 0 || driftMs > 0,
    isUnderrun: driftBeats < 0 || driftMs < 0,
  };
}

export function resolveDefaultAlignmentMode(
  analysis: AlignmentAnalysis,
  tempoBpm: number,
  evidence: BeatDetectionEvidence = UNAVAILABLE_BEAT_DETECTION_EVIDENCE,
): AudioClipAlignmentMode {
  if (analysis.isExact) {
    return "keep";
  }
  if (analysis.isWithinTolerance) {
    return analysis.isOverrun ? "trim" : "pad";
  }
  if (
    evidence.status === "high" &&
    (evidence.confidence ?? 0) >= BEAT_DETECTION_HIGH_CONFIDENCE_THRESHOLD &&
    (evidence.transientCount ?? 0) >= BEAT_DETECTION_MIN_TRANSIENTS_FOR_STRETCH &&
    evidence.matchesProjectTempo === true &&
    isStretchSupportedForAnalysis(analysis, tempoBpm)
  ) {
    return "stretch";
  }
  return "keep";
}

export function beatDetectionEvidenceToAlignmentFields(
  evidence: BeatDetectionEvidence,
): Pick<
  AudioClipAlignment,
  | "beatDetectionStatus"
  | "beatDetectionConfidence"
  | "beatDetectionEstimatedBpm"
  | "beatDetectionTransientCount"
  | "beatDetectionMatchesProjectTempo"
  | "beatDetectionMethod"
> {
  return {
    beatDetectionStatus: evidence.status,
    ...(evidence.confidence != null
      ? { beatDetectionConfidence: evidence.confidence }
      : {}),
    ...(evidence.estimatedBpm != null
      ? { beatDetectionEstimatedBpm: evidence.estimatedBpm }
      : {}),
    ...(evidence.transientCount != null
      ? { beatDetectionTransientCount: evidence.transientCount }
      : {}),
    ...(evidence.matchesProjectTempo != null
      ? { beatDetectionMatchesProjectTempo: evidence.matchesProjectTempo }
      : {}),
    ...(evidence.method ? { beatDetectionMethod: evidence.method } : {}),
  };
}

export function listAlignmentModeChoices(
  analysis: AlignmentAnalysis,
  tempoBpm: number,
  evidence: BeatDetectionEvidence = UNAVAILABLE_BEAT_DETECTION_EVIDENCE,
  defaultMode?: AudioClipAlignmentMode,
): AudioClipAlignmentMode[] {
  if (analysis.isExact) {
    return ["keep"];
  }

  const resolvedDefault =
    defaultMode ?? resolveDefaultAlignmentMode(analysis, tempoBpm, evidence);
  const stretchAvailable = isStretchSupportedForAnalysis(analysis, tempoBpm);
  const directionalModes: AudioClipAlignmentMode[] = analysis.isOverrun
    ? ["trim", ...(stretchAvailable ? (["stretch"] as const) : []), "keep"]
    : analysis.isUnderrun
      ? ["pad", ...(stretchAvailable ? (["stretch"] as const) : []), "keep"]
      : ["trim"];

  const ordered = [resolvedDefault];
  for (const mode of directionalModes) {
    if (!ordered.includes(mode)) {
      ordered.push(mode);
    }
  }
  return ordered;
}

export function resolveClipDurationBeatsForMode(
  mode: AudioClipAlignmentMode,
  sourceDurationBeats: number,
  requestedDurationBeats: number,
): number {
  if (mode === "keep") {
    return sourceDurationBeats;
  }
  return requestedDurationBeats;
}

export function buildAudioClipAlignment(
  mode: AudioClipAlignmentMode,
  analysis: AlignmentAnalysis,
  tempoBpm: number,
  timelineClamped = false,
  evidence: BeatDetectionEvidence = UNAVAILABLE_BEAT_DETECTION_EVIDENCE,
): AudioClipAlignment {
  return audioClipAlignmentSchema.parse({
    requestedDurationSeconds: analysis.requestedDurationSeconds,
    sourceDurationSeconds: analysis.sourceDurationSeconds,
    requestedDurationBeats: analysis.requestedDurationBeats,
    driftMs: analysis.driftMs,
    driftBeats: analysis.driftBeats,
    tempoBpm,
    mode,
    sourceSecondsPerBeat: computeSourceSecondsPerBeat(
      analysis.sourceDurationSeconds,
      analysis.requestedDurationBeats,
    ),
    ...(timelineClamped ? { timelineClamped: true } : {}),
    ...beatDetectionEvidenceToAlignmentFields(evidence),
  });
}

/**
 * Alignment for audio that is as long as it should be at this tempo, or undefined for a
 * file too long to have one.
 */
export function alignAtNaturalSpeed(
  mode: AudioClipAlignmentMode,
  sourceDurationSeconds: number,
  tempoBpm: number,
): AudioClipAlignment | undefined {
  if (sourceDurationSeconds > MAX_ALIGNMENT_SOURCE_DURATION_SECONDS) return undefined;
  const beats = (sourceDurationSeconds * tempoBpm) / 60;
  return buildAudioClipAlignment(
    mode,
    analyzeGridDurationDrift({
      sourceDurationBeats: beats,
      requestedDurationBeats: beats,
      tempoBpm,
    }),
    tempoBpm,
  );
}

export function formatSignedDriftLabel(
  driftMs: number,
  driftBeats: number,
): string {
  if (driftMs === 0 && Math.abs(driftBeats) < 1e-6) {
    return "exact length";
  }
  const msLabel =
    driftMs === 0 ? "0ms" : `${driftMs > 0 ? "+" : ""}${driftMs}ms`;
  const beatLabel =
    Math.abs(driftBeats) < 1e-6
      ? "0 beats"
      : `${driftBeats > 0 ? "+" : ""}${driftBeats.toFixed(2)} beats`;
  return `${msLabel} (${beatLabel}) vs requested`;
}

const MODE_LABELS: Record<AudioClipAlignmentMode, string> = {
  trim: "Trim to bar grid",
  pad: "Pad to bar grid",
  stretch: "Stretch to bar grid",
  keep: "Keep natural length",
};

export function alignmentModeLabel(mode: AudioClipAlignmentMode): string {
  return MODE_LABELS[mode];
}

export function buildAlignmentTakeDescription(
  mode: AudioClipAlignmentMode,
  analysis: AlignmentAnalysis,
  timelineClamped: boolean,
  isDefault: boolean,
  evidence: BeatDetectionEvidence = UNAVAILABLE_BEAT_DETECTION_EVIDENCE,
  tempoBpm?: number,
  sourceSecondsPerBeat?: number,
): string {
  const parts = [
    `${alignmentModeLabel(mode)}${isDefault ? " (default)" : ""}`,
    formatSignedDriftLabel(analysis.driftMs, analysis.driftBeats),
  ];
  if (mode === "stretch") {
    parts.push("Pitch-preserving stretch is active on playback and bounce.");
    const stretchRateLimited =
      tempoBpm != null &&
      sourceSecondsPerBeat != null &&
      !isStretchPlaybackRateSupported(
        stretchPlaybackRateAtTempo(sourceSecondsPerBeat, tempoBpm),
      );
    if (stretchRateLimited) {
      parts.push(
        "Stretch rate is limited at this tempo; playback may stop before the requested timeline endpoint.",
      );
    }
    if (isDefault && evidence.status === "high") {
      parts.push(
        `Auto-selected from high-confidence beat detection (${Math.round((evidence.confidence ?? 0) * 100)}%).`,
      );
    } else if (isDefault) {
      parts.push("Explicit stretch alternative.");
    }
  }
  if (evidence.status !== "unavailable") {
    const confidenceLabel =
      evidence.confidence != null
        ? `${evidence.status} (${Math.round(evidence.confidence * 100)}%)`
        : evidence.status;
    const bpmLabel =
      evidence.estimatedBpm != null ? `${evidence.estimatedBpm.toFixed(1)} BPM` : "unknown BPM";
    parts.push(`Beat detection: ${confidenceLabel} · ${bpmLabel}`);
  } else {
    parts.push("Beat detection unavailable.");
  }
  if (timelineClamped) {
    parts.push("Timeline end clamped the target duration.");
  }
  return parts.join(" · ");
}

export function beatDetectionEvidenceToCompactSummary(
  evidence: BeatDetectionEvidence,
): CompactBeatDetectionSummary {
  return {
    status: evidence.status,
    method: evidence.method ?? "local-transient-bpm",
    ...(evidence.confidence != null ? { confidence: evidence.confidence } : {}),
    ...(evidence.estimatedBpm != null ? { estimatedBpm: evidence.estimatedBpm } : {}),
    ...(evidence.transientCount != null ? { transientCount: evidence.transientCount } : {}),
    ...(evidence.matchesProjectTempo != null
      ? { matchesProjectTempo: evidence.matchesProjectTempo }
      : {}),
  };
}

export function isAutoSelectedStretchDefault(
  analysis: AlignmentAnalysis,
  tempoBpm: number,
  evidence: BeatDetectionEvidence,
  defaultMode: AudioClipAlignmentMode,
): boolean {
  if (defaultMode !== "stretch") {
    return false;
  }
  return (
    resolveDefaultAlignmentMode(analysis, tempoBpm, UNAVAILABLE_BEAT_DETECTION_EVIDENCE) !==
    "stretch"
  );
}

export function buildCompactAlignmentSummary(
  analysis: AlignmentAnalysis,
  choices: readonly AudioClipAlignmentMode[],
  tempoBpm: number,
  timelineClamped = false,
  evidence: BeatDetectionEvidence = UNAVAILABLE_BEAT_DETECTION_EVIDENCE,
  defaultMode: AudioClipAlignmentMode = resolveDefaultAlignmentMode(
    analysis,
    tempoBpm,
    evidence,
  ),
): CompactAlignmentSummary {
  return {
    driftMs: analysis.driftMs,
    driftBeats: analysis.driftBeats,
    defaultMode,
    sourceDurationBeats: analysis.sourceDurationBeats,
    requestedDurationBeats: analysis.requestedDurationBeats,
    ...(timelineClamped ? { timelineClamped: true } : {}),
    choiceCount: choices.length,
    choices,
    beatDetection: beatDetectionEvidenceToCompactSummary(evidence),
    autoSelectedStretch: isAutoSelectedStretchDefault(
      analysis,
      tempoBpm,
      evidence,
      defaultMode,
    ),
  };
}

export function buildAlignmentDisplayRows(
  alignment: AudioClipAlignment,
  options: { isImportedLoop?: boolean } = {},
): AlignmentDisplayRow[] {
  const rows: AlignmentDisplayRow[] = [
    {
      label: "Requested duration",
      value: `${alignment.requestedDurationSeconds.toFixed(2)}s · ${alignment.requestedDurationBeats.toFixed(2)} beats`,
    },
    {
      label: "Decoded source duration",
      value: `${alignment.sourceDurationSeconds.toFixed(2)}s`,
    },
    {
      label: "Drift",
      value: formatSignedDriftLabel(alignment.driftMs, alignment.driftBeats),
    },
    {
      label: "Alignment mode",
      value: alignmentModeLabel(alignment.mode),
    },
  ];

  if (alignment.mode === "stretch") {
    if (options.isImportedLoop) {
      rows.push({
        label: "Original tempo",
        value: `${Number((60 / alignment.sourceSecondsPerBeat).toFixed(1))} BPM`,
      });
    }
    rows.push({
      label: "Stretch playback",
      value: "Pitch-preserving time-stretch (active)",
    });
  }
  if (alignment.timelineClamped) {
    rows.push({
      label: "Timeline clamp",
      value: "Target duration was shortened to fit the project end",
    });
  }
  if (alignment.beatDetectionStatus) {
    const parts: string[] = [];
    if (alignment.beatDetectionConfidence != null) {
      parts.push(
        `${alignment.beatDetectionStatus} (${Math.round(alignment.beatDetectionConfidence * 100)}%)`,
      );
    } else {
      parts.push(alignment.beatDetectionStatus);
    }
    if (alignment.beatDetectionEstimatedBpm != null) {
      parts.push(`${alignment.beatDetectionEstimatedBpm.toFixed(1)} BPM`);
    }
    if (alignment.beatDetectionTransientCount != null) {
      parts.push(`${alignment.beatDetectionTransientCount} transients`);
    }
    if (alignment.beatDetectionMatchesProjectTempo != null) {
      parts.push(
        alignment.beatDetectionMatchesProjectTempo
          ? "matches project tempo"
          : "does not match project tempo",
      );
    }
    rows.push({
      label: "Beat detection",
      value: parts.join(" · "),
    });
  }

  return rows;
}

export function isStretchRateLimitedAtTempo(
  alignment: AudioClipAlignment,
  tempoBpm: number,
): boolean {
  if (alignment.mode !== "stretch") {
    return false;
  }
  return !isStretchPlaybackRateSupported(
    stretchPlaybackRateAtTempo(alignment.sourceSecondsPerBeat, tempoBpm),
  );
}

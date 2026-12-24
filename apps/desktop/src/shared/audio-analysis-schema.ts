import { NOTE_NAMES } from "@composer/song/music-theory";
import { z } from "zod";

/** Bump when analysis algorithms or default options change. */
export const AUDIO_ANALYSIS_ALGORITHM_VERSION = 5;

export const MAX_ANALYSIS_DURATION_SECONDS = 120;
export const MAX_ANALYSIS_SAMPLE_RATE = 22_050;
export const MAX_SECTION_BOUNDARIES = 8;
export const MAX_WAVEFORM_LANDMARKS = 16;
export const MAX_TRANSIENT_REPORT_COUNT = 32;
export const MAX_AGENT_ANALYSIS_JSON_CHARS = 16_384;

export const confidenceSchema = z.number().min(0).max(1);

export const measuredValueSchema = z
  .object({
    kind: z.literal("measured"),
    value: z.number().finite(),
    unit: z.string().min(1).max(32),
  })
  .strict();

export const estimatedValueSchema = z
  .object({
    kind: z.literal("estimated"),
    value: z.number().finite(),
    unit: z.string().min(1).max(32),
    confidence: confidenceSchema,
    method: z.string().min(1).max(64),
  })
  .strict();

export const unknownValueSchema = z
  .object({
    kind: z.literal("unknown"),
    reason: z.string().min(1).max(120),
  })
  .strict();

export const scalarAnalysisFieldSchema = z.union([
  measuredValueSchema,
  estimatedValueSchema,
  unknownValueSchema,
]);

export type ScalarAnalysisField = z.infer<typeof scalarAnalysisFieldSchema>;

export const audioSourceRangeSchema = z
  .object({
    startSeconds: z.number().min(0),
    endSeconds: z.number().min(0),
    durationSeconds: z.number().min(0),
  })
  .strict()
  .refine((range) => range.endSeconds >= range.startSeconds, {
    message: "endSeconds must be >= startSeconds",
  })
  .refine(
    (range) => Math.abs(range.durationSeconds - (range.endSeconds - range.startSeconds)) < 0.001,
    { message: "durationSeconds must match end - start" },
  );

export type AudioSourceRange = z.infer<typeof audioSourceRangeSchema>;

export const analyzedCoverageSchema = z
  .object({
    requestedDurationSeconds: z.number().min(0),
    analyzedDurationSeconds: z.number().min(0),
    method: z.enum(["full", "head-window", "deterministic-sampling"]),
    limitation: z.string().max(200).optional(),
  })
  .strict()
  .refine((coverage) => coverage.analyzedDurationSeconds <= coverage.requestedDurationSeconds + 0.001, {
    message: "analyzed duration cannot exceed requested duration",
  });

export type AnalyzedCoverage = z.infer<typeof analyzedCoverageSchema>;

export const waveformLandmarkSchema = z
  .object({
    timeSeconds: z.number().min(0),
    kind: z.enum(["onset", "novelty-peak"]),
    strength: z.number().min(0).max(1),
  })
  .strict();

export const sectionBoundarySchema = z
  .object({
    timeSeconds: z.number().min(0),
    confidence: confidenceSchema,
  })
  .strict();

export const vocalPresenceSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("measured"),
      present: z.boolean(),
      method: z.literal("word-timestamps"),
      wordCountInRange: z.number().int().min(0),
    })
    .strict(),
  z
    .object({
      kind: z.literal("estimated"),
      present: z.boolean(),
      confidence: confidenceSchema,
      method: z.string().min(1).max(64),
    })
    .strict(),
  z
    .object({
      kind: z.literal("unknown"),
      reason: z.string().min(1).max(120),
    })
    .strict(),
]);

export type VocalPresence = z.infer<typeof vocalPresenceSchema>;

/** One chord held for a stretch of the file. Stretches with no clear chord are left out. */
export const chordSpanSchema = z
  .object({
    root: z.enum(NOTE_NAMES),
    quality: z.enum(["major", "minor"]),
    startSeconds: z.number().min(0),
    endSeconds: z.number().min(0),
    confidence: confidenceSchema,
  })
  .strict();

export type ChordSpan = z.infer<typeof chordSpanSchema>;

export const audioAnalysisResultSchema = z
  .object({
    algorithmVersion: z.number().int().positive(),
    sourceRange: audioSourceRangeSchema,
    analyzedCoverage: analyzedCoverageSchema,
    channels: z.number().int().min(1).max(8),
    sampleRate: z.number().int().positive(),
    analyzedSampleRate: z.number().int().positive(),
    peakDbfs: scalarAnalysisFieldSchema,
    rmsDbfs: scalarAnalysisFieldSchema,
    loudnessDb: scalarAnalysisFieldSchema,
    silenceRatio: scalarAnalysisFieldSchema,
    transientCount: scalarAnalysisFieldSchema,
    transientDensityPerSecond: scalarAnalysisFieldSchema,
    bpm: scalarAnalysisFieldSchema,
    key: z.union([
      z
        .object({
          kind: z.literal("estimated"),
          pitchClass: z.string().min(1).max(3),
          scale: z.enum(["major", "minor"]),
          confidence: confidenceSchema,
          method: z.string().min(1).max(64),
        })
        .strict(),
      z
        .object({
          kind: z.literal("unknown"),
          reason: z.string().min(1).max(120),
        })
        .strict(),
    ]),
    chords: z.discriminatedUnion("kind", [
      z
        .object({
          kind: z.literal("estimated"),
          spans: z.array(chordSpanSchema).min(1),
          method: z.string().min(1).max(64),
        })
        .strict(),
      unknownValueSchema,
    ]),
    spectralCentroidHz: scalarAnalysisFieldSchema,
    brightness: z.union([
      z
        .object({
          kind: z.literal("estimated"),
          descriptor: z.enum(["dark", "balanced", "bright"]),
          confidence: confidenceSchema,
          method: z.string().min(1).max(64),
        })
        .strict(),
      z
        .object({
          kind: z.literal("unknown"),
          reason: z.string().min(1).max(120),
        })
        .strict(),
    ]),
    waveformLandmarks: z.array(waveformLandmarkSchema).max(MAX_WAVEFORM_LANDMARKS),
    sectionBoundaries: z.array(sectionBoundarySchema).max(MAX_SECTION_BOUNDARIES),
    vocalPresence: vocalPresenceSchema,
  })
  .strict();

export type AudioAnalysisResult = z.infer<typeof audioAnalysisResultSchema>;

export const wordTimestampSummarySchema = z
  .object({
    wordCount: z.number().int().min(0),
    spanStartMs: z.number().int().min(0).optional(),
    spanEndMs: z.number().int().min(0).optional(),
  })
  .strict();

export type WordTimestampSummary = z.infer<typeof wordTimestampSummarySchema>;

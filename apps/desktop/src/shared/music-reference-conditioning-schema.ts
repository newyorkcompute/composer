import { z } from "zod";
import { audioAssetPathSchema } from "./project-file";
import {
  MAX_COMPOSITION_PLAN_GENERATION_CHUNK_TEXT_LENGTH,
  musicRequestIdSchema,
} from "./music-generation-schema";
import { MAX_PROVIDER_ID_LENGTH } from "./music-generation-provenance";
import {
  MAX_CONDITIONING_REFERENCE_RANGE_MS,
  MAX_REFERENCE_CONDITIONING_OUTPUT_MS,
  MIN_CONDITIONING_REFERENCE_RANGE_MS,
  MIN_REFERENCE_CONDITIONING_OUTPUT_MS,
} from "./music-reference-conditioning-constants";

const millisecondRangeSchema = z
  .object({
    startMs: z.number().int().min(0).max(600_000),
    endMs: z.number().int().min(0).max(600_000),
  })
  .strict()
  .refine((range) => range.endMs > range.startMs, {
    message: "endMs must be greater than startMs",
  });

const providerSongIdSchema = z.string().trim().min(1).max(MAX_PROVIDER_ID_LENGTH);

const conditioningStrengthSchema = z.enum(["low", "medium", "high", "xhigh"]);

export const musicReferenceConditioningGenerationSchema = z
  .object({
    text: z.string().max(MAX_COMPOSITION_PLAN_GENERATION_CHUNK_TEXT_LENGTH),
    positiveStyles: z.array(z.string().max(200)).max(50),
    negativeStyles: z.array(z.string().max(200)).max(50).default([]),
    contextAdherence: z.enum(["low", "medium", "high"]).optional(),
  })
  .strict();

export const musicReferenceConditioningRequestSchema = z
  .object({
    requestId: musicRequestIdSchema,
    projectGeneration: z.number().int().min(0),
    assetPath: audioAssetPathSchema,
    providerSongId: providerSongIdSchema.optional(),
    referenceRangeMs: millisecondRangeSchema,
    outputDurationMs: z
      .number()
      .int()
      .min(MIN_REFERENCE_CONDITIONING_OUTPUT_MS)
      .max(MAX_REFERENCE_CONDITIONING_OUTPUT_MS),
    generation: musicReferenceConditioningGenerationSchema,
    conditionStrength: conditioningStrengthSchema,
    forceInstrumental: z.boolean().optional(),
    confirmUploadCost: z.boolean(),
  })
  .strict()
  .superRefine((request, ctx) => {
    const referenceDurationMs =
      request.referenceRangeMs.endMs - request.referenceRangeMs.startMs;
    if (referenceDurationMs < MIN_CONDITIONING_REFERENCE_RANGE_MS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["referenceRangeMs"],
        message: `Reference range must be at least ${MIN_CONDITIONING_REFERENCE_RANGE_MS}ms.`,
      });
    }
    if (referenceDurationMs > MAX_CONDITIONING_REFERENCE_RANGE_MS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["referenceRangeMs"],
        message: `Reference range must be at most ${MAX_CONDITIONING_REFERENCE_RANGE_MS}ms.`,
      });
    }
  });

export type MusicReferenceConditioningRequest = z.infer<
  typeof musicReferenceConditioningRequestSchema
>;

export type MusicReferenceConditioningRequestInput = Omit<
  MusicReferenceConditioningRequest,
  "requestId"
>;

export const MUSIC_REFERENCE_CONDITIONING_CONFIRMATION_REQUIRED_KIND =
  "music-reference-conditioning-confirmation-required" as const;

export type MusicReferenceConditioningConfirmationRequiredEnvelope = {
  kind: typeof MUSIC_REFERENCE_CONDITIONING_CONFIRMATION_REQUIRED_KIND;
  message: string;
  requiresUpload: true;
};

export function isMusicReferenceConditioningConfirmationRequiredEnvelope(
  value: unknown,
): value is MusicReferenceConditioningConfirmationRequiredEnvelope {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as MusicReferenceConditioningConfirmationRequiredEnvelope).kind ===
      MUSIC_REFERENCE_CONDITIONING_CONFIRMATION_REQUIRED_KIND
  );
}

export function createMusicReferenceConditioningConfirmationRequiredEnvelope(
  message: string,
): MusicReferenceConditioningConfirmationRequiredEnvelope {
  return {
    kind: MUSIC_REFERENCE_CONDITIONING_CONFIRMATION_REQUIRED_KIND,
    message,
    requiresUpload: true,
  };
}

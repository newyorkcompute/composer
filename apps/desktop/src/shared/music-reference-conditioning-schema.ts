import { z } from "zod";
import { audioAssetPathSchema } from "@composer/song/project-file";
import { MAX_COMPOSITION_PLAN_GENERATION_CHUNK_TEXT_LENGTH } from "@composer/song/composition-plan";
import { musicRequestIdSchema } from "./music-generation-schema";
import { MAX_PROVIDER_ID_LENGTH } from "@composer/song/music-generation-provenance";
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

/** 30 seconds of 48 kHz 16-bit stereo, with room for the header. */
const MAX_REFERENCE_UPLOAD_BYTES =
  (MAX_CONDITIONING_REFERENCE_RANGE_MS / 1000) * 48_000 * 4 + 1024;

const musicReferenceUploadSchema = z
  .object({
    wav: z
      .custom<Uint8Array>((value) => value instanceof Uint8Array)
      .refine((wav) => wav.byteLength <= MAX_REFERENCE_UPLOAD_BYTES, {
        message: "Reference audio is too long.",
      }),
    /** The selected audio, relative to the WAV. */
    referenceRangeMs: millisecondRangeSchema,
  })
  .strict();

export type MusicReferenceUpload = z.infer<typeof musicReferenceUploadSchema>;

export const musicReferenceConditioningRequestSchema = z
  .object({
    requestId: musicRequestIdSchema,
    projectGeneration: z.number().int().min(0),
    assetPath: audioAssetPathSchema,
    providerSongId: providerSongIdSchema.optional(),
    sourceModelId: z.string().trim().min(1).max(64).optional(),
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
    /** Only the selected audio. Lyria needs it; ElevenLabs reads the asset. */
    upload: musicReferenceUploadSchema.optional(),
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

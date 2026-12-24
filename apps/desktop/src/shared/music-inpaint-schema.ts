import { z } from "zod";
import { audioAssetPathSchema } from "@composer/song/project-file";
import { MAX_COMPOSITION_PLAN_GENERATION_CHUNK_TEXT_LENGTH } from "@composer/song/composition-plan";
import { musicRequestIdSchema } from "./music-generation-schema";
import { lyricsSchema, MAX_PROVIDER_ID_LENGTH } from "@composer/song/music-generation-provenance";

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

export const musicInpaintReplacementSchema = z
  .object({
    text: z.string().max(MAX_COMPOSITION_PLAN_GENERATION_CHUNK_TEXT_LENGTH),
    positiveStyles: z.array(z.string().max(200)).max(50),
    negativeStyles: z.array(z.string().max(200)).max(50).default([]),
    contextAdherence: z.enum(["low", "medium", "high"]).optional(),
    durationMs: z.number().int().min(3_000).max(120_000).optional(),
  })
  .strict();

export const musicInpaintRequestSchema = z
  .object({
    requestId: musicRequestIdSchema,
    projectGeneration: z.number().int().min(0),
    assetPath: audioAssetPathSchema,
    providerSongId: providerSongIdSchema.optional(),
    sourceModelId: z.string().trim().min(1).max(64).optional(),
    /** The words of a clip from Lyria, which does not repeat those it keeps. */
    sourceLyrics: lyricsSchema.optional(),
    sourceWindowMs: millisecondRangeSchema,
    replaceRangeMs: millisecondRangeSchema,
    replacement: musicInpaintReplacementSchema,
    confirmUploadCost: z.boolean(),
  })
  .strict()
  .superRefine((request, ctx) => {
    if (
      request.replaceRangeMs.startMs < request.sourceWindowMs.startMs ||
      request.replaceRangeMs.endMs > request.sourceWindowMs.endMs
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["replaceRangeMs"],
        message: "Replacement range must lie inside the clip source window.",
      });
    }
    if (request.replaceRangeMs.endMs - request.replaceRangeMs.startMs < 3_000) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["replaceRangeMs"],
        message: "Replacement range must be at least 3000ms.",
      });
    }
  });

export type MusicInpaintRequest = z.infer<typeof musicInpaintRequestSchema>;

export type MusicInpaintRequestInput = Omit<MusicInpaintRequest, "requestId">;

export const MUSIC_INPAINT_CONFIRMATION_REQUIRED_KIND =
  "music-inpaint-confirmation-required" as const;

export type MusicInpaintConfirmationRequiredEnvelope = {
  kind: typeof MUSIC_INPAINT_CONFIRMATION_REQUIRED_KIND;
  message: string;
  requiresUpload: true;
};

export function isMusicInpaintConfirmationRequiredEnvelope(
  value: unknown,
): value is MusicInpaintConfirmationRequiredEnvelope {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as MusicInpaintConfirmationRequiredEnvelope).kind ===
      MUSIC_INPAINT_CONFIRMATION_REQUIRED_KIND
  );
}

export function createMusicInpaintConfirmationRequiredEnvelope(
  message: string,
): MusicInpaintConfirmationRequiredEnvelope {
  return {
    kind: MUSIC_INPAINT_CONFIRMATION_REQUIRED_KIND,
    message,
    requiresUpload: true,
  };
}

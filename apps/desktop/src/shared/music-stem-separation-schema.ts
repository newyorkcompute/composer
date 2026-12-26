import { z } from "zod";
import { audioAssetPathSchema } from "@composer/song/project-file";
import { musicRequestIdSchema } from "@composer/ai-music/music-generation-schema";
import { MAX_PROVIDER_ID_LENGTH } from "@composer/song/music-generation-provenance";
import { MAX_STEM_LABEL_LENGTH } from "@composer/ai-music/elevenlabs-stem-limits";

export const musicStemSeparationRequestSchema = z
  .object({
    requestId: musicRequestIdSchema,
    projectGeneration: z.number().int().min(0),
    assetPath: audioAssetPathSchema,
    confirmCost: z.boolean(),
    /** Two stems, the vocals and the rest, instead of one per instrument group. */
    vocalsOnly: z.boolean().optional(),
  })
  .strict();

export type MusicStemSeparationRequest = z.infer<
  typeof musicStemSeparationRequestSchema
>;

export type MusicStemSeparationRequestInput = Omit<
  MusicStemSeparationRequest,
  "requestId"
>;

export const MUSIC_STEM_SEPARATION_CONFIRMATION_REQUIRED_KIND =
  "music-stem-separation-confirmation-required" as const;

export type MusicStemSeparationConfirmationRequiredEnvelope = {
  kind: typeof MUSIC_STEM_SEPARATION_CONFIRMATION_REQUIRED_KIND;
  message: string;
  requiresPaidOperation: true;
};

export function isMusicStemSeparationConfirmationRequiredEnvelope(
  value: unknown,
): value is MusicStemSeparationConfirmationRequiredEnvelope {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as MusicStemSeparationConfirmationRequiredEnvelope).kind ===
      MUSIC_STEM_SEPARATION_CONFIRMATION_REQUIRED_KIND
  );
}

export function createMusicStemSeparationConfirmationRequiredEnvelope(
  message: string,
): MusicStemSeparationConfirmationRequiredEnvelope {
  return {
    kind: MUSIC_STEM_SEPARATION_CONFIRMATION_REQUIRED_KIND,
    message,
    requiresPaidOperation: true,
  };
}

const providerRequestIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_PROVIDER_ID_LENGTH);

export const importedStemFileSchema = z
  .object({
    name: z.string().min(1).max(120),
    assetPath: audioAssetPathSchema,
    url: z.string().min(1),
    stemLabel: z.string().trim().min(1).max(MAX_STEM_LABEL_LENGTH),
  })
  .strict();

export type ImportedStemFile = z.infer<typeof importedStemFileSchema>;

export const musicStemSeparationSuccessSchema = z
  .object({
    stems: z.array(importedStemFileSchema).min(1).max(8),
    clientRequestId: musicRequestIdSchema,
    providerRequestId: providerRequestIdSchema.optional(),
  })
  .strict();

export type MusicStemSeparationSuccess = z.infer<
  typeof musicStemSeparationSuccessSchema
>;

import { LYRIA_MAX_UPLOAD_MS, LYRIA_MIN_UPLOAD_MS } from "@composer/ai-music/lyria-limits";
import { z } from "zod";

import type { MusicGenerationSuccessMetadata } from "@composer/song/music-generation-provenance";
import { musicRequestIdSchema } from "./music-generation-schema";
import { MUSIC_PROVIDER_IDS } from "./music-provider";

/** 48 kHz 16-bit stereo, with room for the header. */
const MAX_LAYER_UPLOAD_BYTES = (LYRIA_MAX_UPLOAD_MS / 1000) * 48_000 * 4 + 1024;

export const musicLayerPromptSchema = z.object({
  description: z.string().trim().min(1).max(1000),
  part: z.string().trim().min(1).max(80),
  otherParts: z.string().trim().min(1).max(300),
});

export const musicLayerVoiceSchema = z
  .object({ lyrics: z.string().trim().min(1).max(1500).optional() })
  .strict();

export const musicLayerRequestSchema = musicLayerPromptSchema
  .extend({
    /** Set when the part is sung. Lyria writes the words when there are none. */
    voice: musicLayerVoiceSchema.optional(),
    requestId: musicRequestIdSchema,
    providerId: z.enum(MUSIC_PROVIDER_IDS),
    /** A mix of the selected bars, without the new part: a WAV, or an M4A for Mureka, which takes no WAV, and when a WAV would be too large to send. */
    mix: z
      .custom<Uint8Array>((value) => value instanceof Uint8Array)
      .refine((mix) => mix.byteLength <= MAX_LAYER_UPLOAD_BYTES, {
        message: "The selected bars are too long.",
      }),
    durationMs: z.number().int().min(LYRIA_MIN_UPLOAD_MS).max(LYRIA_MAX_UPLOAD_MS),
    /** No key: a project's default key can be wrong, and Lyria hears it. */
    tempoBpm: z.number().positive().max(400),
    canSplit: z.boolean().optional(),
  })
  .strict();

export type MusicLayerRequest = z.infer<typeof musicLayerRequestSchema>;

export interface MusicLayerResult {
  /** The mix as Lyria re-created it with the new part, used to check timing. Mureka returns none. */
  arrangement?: Uint8Array;
  /** Only the new part. Missing if Google returned just the arrangement, after a request with `canSplit`. */
  layer?: Uint8Array;
  generationSuccess: MusicGenerationSuccessMetadata;
}

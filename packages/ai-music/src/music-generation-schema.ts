import { z } from "zod";

import { compositionPlanGenerationChunkSchema, compositionPlanSchema } from "@composer/song/composition-plan";
import { MAX_LYRICS_LENGTH } from "@composer/song/music-generation-provenance";
import { ACE_MUSIC_MAX_SCORE_LENGTH } from "./ace-music-limits";
import { MAX_PROMPT_MUSIC_LENGTH_MS, MUSIC_PROVIDER_IDS } from "./music-provider";

const musicRequestIdSchema = z.string().uuid();

export { musicRequestIdSchema };

const generationOnlyCompositionPlanSchema = z
  .object({
    chunks: z.array(compositionPlanGenerationChunkSchema).min(1).max(30),
  })
  .refine(
    (plan) => {
      const totalDurationMs = plan.chunks.reduce(
        (sum, chunk) => sum + chunk.durationMs,
        0,
      );
      return totalDurationMs >= 3000 && totalDurationMs <= 600000;
    },
    {
      message: "Total composition plan duration must be between 3000ms and 600000ms.",
    },
  );

export const musicPlanRequestSchema = z.object({
  prompt: z.string().trim().min(1).max(2000),
  musicLengthMs: z.number().int().min(3000).max(600000),
  sourceCompositionPlan: generationOnlyCompositionPlanSchema.optional(),
  projectGeneration: z.number().int().min(0),
  requestId: musicRequestIdSchema,
});

export type MusicPlanRequest = z.infer<typeof musicPlanRequestSchema>;

export const musicLyricsSchema = z.string().trim().min(1).max(MAX_LYRICS_LENGTH);

const promptBasedMusicGenerationRequestSchema = z.object({
  prompt: z.string().trim().min(1).max(2000),
  musicLengthMs: z.number().int().min(3000).max(MAX_PROMPT_MUSIC_LENGTH_MS),
  forceInstrumental: z.boolean().optional(),
  /** Words to sing. */
  lyrics: musicLyricsSchema.optional(),
  /** Chords and melody to build the music around, for a provider that has the `score` capability. */
  score: z.string().max(ACE_MUSIC_MAX_SCORE_LENGTH).optional(),
  /** Goes before the active provider, if it can be used. */
  providerId: z.enum(MUSIC_PROVIDER_IDS).optional(),
  projectGeneration: z.number().int().min(0),
  requestId: musicRequestIdSchema,
});

const planBasedMusicGenerationRequestSchema = z.object({
  compositionPlan: compositionPlanSchema,
  projectGeneration: z.number().int().min(0),
  requestId: musicRequestIdSchema,
});

export const musicGenerationRequestSchema = z.union([
  promptBasedMusicGenerationRequestSchema,
  planBasedMusicGenerationRequestSchema,
]);

export type MusicGenerationRequest = z.infer<typeof musicGenerationRequestSchema>;

export type MusicGenerationRequestInput = MusicGenerationRequest extends infer Request
  ? Request extends { requestId: string }
    ? Omit<Request, "requestId">
    : never
  : never;

export type MusicPlanRequestInput = Omit<MusicPlanRequest, "requestId">;

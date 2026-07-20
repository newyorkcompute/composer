import { z } from "zod";

export const compositionPlanChunkSchema = z.object({
  text: z.string().max(2000),
  durationMs: z.number().int().min(3000).max(120000),
  positiveStyles: z
    .array(z.string().max(200))
    .max(50),
  negativeStyles: z
    .array(z.string().max(200))
    .max(50)
    .default([]),
  contextAdherence: z.enum(["low", "medium", "high"]).optional(),
});

export type CompositionPlanChunk = z.infer<typeof compositionPlanChunkSchema>;

export const compositionPlanSchema = z
  .object({
    chunks: z.array(compositionPlanChunkSchema).min(1).max(30),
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

export type CompositionPlan = z.infer<typeof compositionPlanSchema>;

export const musicPlanRequestSchema = z.object({
  prompt: z.string().trim().min(1).max(2000),
  musicLengthMs: z.number().int().min(3000).max(600000),
  projectGeneration: z.number().int().min(0),
});

export type MusicPlanRequest = z.infer<typeof musicPlanRequestSchema>;

const promptBasedMusicGenerationRequestSchema = z.object({
  prompt: z.string().trim().min(1).max(2000),
  musicLengthMs: z.number().int().min(3000).max(30000),
  forceInstrumental: z.boolean().optional(),
  projectGeneration: z.number().int().min(0),
});

const planBasedMusicGenerationRequestSchema = z.object({
  compositionPlan: compositionPlanSchema,
  forceInstrumental: z.boolean().optional(),
  projectGeneration: z.number().int().min(0),
});

export const musicGenerationRequestSchema = z.union([
  promptBasedMusicGenerationRequestSchema,
  planBasedMusicGenerationRequestSchema,
]);

export type MusicGenerationRequest = z.infer<typeof musicGenerationRequestSchema>;

export function parseMusicGenerationRequest(body: unknown) {
  return musicGenerationRequestSchema.safeParse(body);
}

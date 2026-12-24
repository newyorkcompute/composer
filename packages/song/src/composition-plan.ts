import { z } from "zod";

/** ElevenLabs music_v2_5 limit for composition-plan generation-chunk `text`. */
export const MAX_COMPOSITION_PLAN_GENERATION_CHUNK_TEXT_LENGTH = 6_132;

const MAX_CONDITIONING_REFERENCE_ID_LENGTH = 128;

const conditioningReferenceStrengthSchema = z.enum([
  "low",
  "medium",
  "high",
  "xhigh",
]);

const millisecondRangeSchema = z
  .object({
    startMs: z.number().int().min(0).max(600_000),
    endMs: z.number().int().min(0).max(600_000),
  })
  .strict()
  .refine((range) => range.endMs > range.startMs, {
    message: "endMs must be greater than startMs",
  });

export const compositionPlanGenerationChunkSchema = z
  .object({
    kind: z.literal("generation"),
    text: z.string().max(MAX_COMPOSITION_PLAN_GENERATION_CHUNK_TEXT_LENGTH),
    durationMs: z.number().int().min(3000).max(120000),
    positiveStyles: z.array(z.string().max(200)).max(50),
    negativeStyles: z.array(z.string().max(200)).max(50).default([]),
    contextAdherence: z.enum(["low", "medium", "high"]).optional(),
    conditioningRef: z
      .object({
        songId: z
          .string()
          .trim()
          .min(1)
          .max(MAX_CONDITIONING_REFERENCE_ID_LENGTH),
        rangeMs: millisecondRangeSchema.optional(),
      })
      .strict()
      .optional(),
    conditionStrength: conditioningReferenceStrengthSchema.optional(),
  })
  .strict();

export type CompositionPlanGenerationChunk = z.infer<
  typeof compositionPlanGenerationChunkSchema
>;

export const compositionPlanAudioReferenceChunkSchema = z
  .object({
    kind: z.literal("audioReference"),
    songId: z.string().trim().min(1).max(128),
    rangeMs: millisecondRangeSchema,
  })
  .strict()
  .refine(
    (chunk) => chunk.rangeMs.endMs - chunk.rangeMs.startMs >= 50,
    {
      message: "Audio reference range must be at least 50ms.",
    },
  );

export type CompositionPlanAudioReferenceChunk = z.infer<
  typeof compositionPlanAudioReferenceChunkSchema
>;

export const compositionPlanChunkSchema = z.discriminatedUnion("kind", [
  compositionPlanGenerationChunkSchema,
  compositionPlanAudioReferenceChunkSchema,
]);

export type CompositionPlanChunk = z.infer<typeof compositionPlanChunkSchema>;

/** @deprecated Use {@link CompositionPlanGenerationChunk} for generation-only chunks. */
export type LegacyCompositionPlanChunk = CompositionPlanGenerationChunk;

export function getCompositionPlanChunkDurationMs(
  chunk: CompositionPlanChunk,
): number {
  if (chunk.kind === "audioReference") {
    return chunk.rangeMs.endMs - chunk.rangeMs.startMs;
  }
  return chunk.durationMs;
}

export const compositionPlanSchema = z
  .object({
    chunks: z
      .array(z.union([compositionPlanGenerationChunkSchema, z.record(z.string(), z.unknown())]))
      .min(1)
      .max(30)
      .transform((chunks) => normalizeCompositionPlanChunks(chunks)),
  })
  .refine(
    (plan) => {
      const totalDurationMs = plan.chunks.reduce(
        (sum, chunk) => sum + getCompositionPlanChunkDurationMs(chunk),
        0,
      );
      return totalDurationMs >= 3000 && totalDurationMs <= 600000;
    },
    {
      message: "Total composition plan duration must be between 3000ms and 600000ms.",
    },
  );

export type CompositionPlan = z.infer<typeof compositionPlanSchema>;

export function createGenerationCompositionPlan(
  chunks: Array<
    Omit<CompositionPlanGenerationChunk, "kind"> & {
      kind?: "generation";
    }
  >,
): CompositionPlan {
  return compositionPlanSchema.parse({ chunks });
}

/** Normalizes legacy generation-only plan chunks (missing `kind`). */
export function normalizeCompositionPlanChunks(
  chunks: ReadonlyArray<Record<string, unknown>>,
): CompositionPlanChunk[] {
  return chunks.map((chunk) => {
    if (chunk.kind === "audioReference") {
      return compositionPlanAudioReferenceChunkSchema.parse(chunk);
    }
    if (chunk.kind === "generation") {
      return compositionPlanGenerationChunkSchema.parse(chunk);
    }
    return compositionPlanGenerationChunkSchema.parse({
      kind: "generation",
      ...chunk,
    });
  });
}

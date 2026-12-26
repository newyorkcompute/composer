import { z } from "zod";
import { musicRequestIdSchema } from "@composer/ai-music/music-generation-schema";

export const musicProgressPhaseSchema = z.enum([
  "connecting",
  "plan-ready",
  "metadata-ready",
  "receiving-audio",
  "finalizing",
  "complete",
]);

export type MusicProgressPhase = z.infer<typeof musicProgressPhaseSchema>;

export const musicProgressEventSchema = z
  .object({
    requestId: musicRequestIdSchema,
    phase: musicProgressPhaseSchema,
    audioChunkCount: z.number().int().min(0).max(1_000_000).optional(),
    decodedAudioBytes: z.number().int().min(0).max(100 * 1024 * 1024).optional(),
  })
  .strict();

export type MusicProgressEvent = z.infer<typeof musicProgressEventSchema>;

export function parseMusicProgressEvent(value: unknown): MusicProgressEvent {
  return musicProgressEventSchema.parse(value);
}

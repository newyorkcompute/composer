import { z } from "zod";

export const musicGenerationRequestSchema = z.object({
  prompt: z.string().trim().min(1).max(2000),
  musicLengthMs: z.number().int().min(3000).max(30000),
  forceInstrumental: z.boolean().optional(),
  projectGeneration: z.number().int().min(0),
});

export type MusicGenerationRequest = z.infer<typeof musicGenerationRequestSchema>;

export function parseMusicGenerationRequest(body: unknown) {
  return musicGenerationRequestSchema.safeParse(body);
}

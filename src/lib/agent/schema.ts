import { z } from "zod";
import { NOTE_NAMES } from "@/lib/project/types";

export const agentToolNameSchema = z.enum([
  "generateChords",
  "generateBass",
  "generateDrums",
  "generateMelodyContinuation",
  "generateDropPack",
]);

export type ComposerPlanTool = z.infer<typeof agentToolNameSchema>;

export const barRangeSchema = z.object({
  startBar: z.number().int().min(0),
  endBar: z.number().int().min(1),
});

export const trackSummarySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  kind: z.enum(["midi", "audio"]),
  clipCount: z.number().int().min(0),
});

export const composerProjectContextSchema = z.object({
  name: z.string().min(1).max(200),
  tempo: z.number().min(20).max(300),
  key: z.enum(NOTE_NAMES),
  scale: z.string().min(1).max(64),
  barRange: barRangeSchema.nullable(),
  selectedTrackIds: z.array(z.string().min(1)).max(32),
  tracks: z.array(trackSummarySchema).min(1).max(64),
});

export type ComposerProjectContext = z.infer<typeof composerProjectContextSchema>;

export const composerRequestSchema = z.object({
  prompt: z.string().trim().min(1).max(4000),
  context: composerProjectContextSchema,
});

export type ComposerRequest = z.infer<typeof composerRequestSchema>;

export const composerPlanSchema = z.object({
  tool: agentToolNameSchema,
  reply: z.string().trim().min(1).max(1000),
  seed: z.number().int().min(0).max(2_147_483_647),
});

export type ComposerPlan = z.infer<typeof composerPlanSchema>;

export const composerPlanResponseSchema = z.object({
  plan: composerPlanSchema,
  source: z.literal("server"),
});

export type ComposerPlanResponse = z.infer<typeof composerPlanResponseSchema>;

export function parseComposerRequest(body: unknown) {
  return composerRequestSchema.safeParse(body);
}

export function parseComposerPlan(value: unknown) {
  return composerPlanSchema.safeParse(value);
}

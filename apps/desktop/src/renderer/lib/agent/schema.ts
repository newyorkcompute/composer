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

export const midiExcerptNoteSchema = z.object({
  pitch: z.number().int().min(0).max(127),
  startBeat: z.number().min(0),
  durationBeats: z.number().min(0),
  velocity: z.number().int().min(1).max(127),
});

export const midiTrackExcerptSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  scope: z.enum(["inRange", "referenceBefore", "referenceAfter"]),
  notes: z.array(midiExcerptNoteSchema).max(128),
});

export type MidiExcerptNote = z.infer<typeof midiExcerptNoteSchema>;
export type MidiTrackExcerpt = z.infer<typeof midiTrackExcerptSchema>;

export const melodyDirectionSchema = z.object({
  relationship: z.enum(["followBass", "complementBass", "independent"]).optional(),
  density: z.enum(["sparse", "medium", "dense"]).optional(),
  contour: z.enum(["arch", "wave", "descending", "ascending", "mixed"]).optional(),
  register: z.enum(["low", "mid", "high"]).optional(),
  rhythmicFeel: z.enum(["straight", "syncopated"]).optional(),
});

export const completeMelodyDirectionSchema = z.object({
  relationship: z.enum(["followBass", "complementBass", "independent"]),
  density: z.enum(["sparse", "medium", "dense"]),
  contour: z.enum(["arch", "wave", "descending", "ascending", "mixed"]),
  register: z.enum(["low", "mid", "high"]),
  rhythmicFeel: z.enum(["straight", "syncopated"]),
});

export type MelodyDirectionInput = z.infer<typeof melodyDirectionSchema>;
export type MelodyDirection = z.infer<typeof completeMelodyDirectionSchema>;

export const composerProjectContextSchema = z.object({
  name: z.string().min(1).max(200),
  tempo: z.number().min(20).max(300),
  key: z.enum(NOTE_NAMES),
  scale: z.string().min(1).max(64),
  barRange: barRangeSchema.nullable(),
  selectedTrackIds: z.array(z.string().min(1)).max(32),
  tracks: z.array(trackSummarySchema).min(1).max(64),
  midiExcerpt: z.array(midiTrackExcerptSchema).max(16),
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
  melodyDirection: melodyDirectionSchema.optional(),
});

export type ComposerPlan = z.infer<typeof composerPlanSchema>;

/** Strict OpenAI structured-output shape: every property must be required. */
export const composerModelPlanSchema = z.object({
  tool: agentToolNameSchema,
  reply: z.string().trim().min(1).max(1000),
  seed: z.number().int().min(0).max(2_147_483_647),
  melodyDirection: completeMelodyDirectionSchema.nullable(),
});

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

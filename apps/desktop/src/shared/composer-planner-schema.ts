import { z } from "zod";

import { NOTE_NAMES } from "./music-theory";
import {
  barRangeSchema,
  boundedIdSchema,
  boundedNameSchema,
  midiExcerptNoteSchema,
} from "./agent-bounds";
import { scopedOverviewSchema } from "./scoped-overview-schema";

export const agentToolNameSchema = z.enum([
  "generateMidiChords",
  "generateMidiBass",
  "generateMidiDrums",
  "generateMidiMelody",
  "generateMidiDropPack",
]);

export type ComposerPlanTool = z.infer<typeof agentToolNameSchema>;

export { barRangeSchema };

export const trackSummarySchema = z
  .object({
    id: boundedIdSchema,
    name: boundedNameSchema,
    kind: z.enum(["midi", "audio"]),
    clipCount: z.number().int().min(0),
  })
  .strict();

export const midiTrackExcerptSchema = z
  .object({
    id: boundedIdSchema,
    name: boundedNameSchema,
    scope: z.enum(["inRange", "referenceBefore", "referenceAfter"]),
    notes: z.array(midiExcerptNoteSchema).max(128),
    notesTruncated: z.boolean().optional(),
    totalNotesInScope: z.number().int().min(0).optional(),
  })
  .strict();

export type MidiExcerptNote = z.infer<typeof midiExcerptNoteSchema>;
export type MidiTrackExcerpt = z.infer<typeof midiTrackExcerptSchema>;

export { midiExcerptNoteSchema } from "./agent-bounds";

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

export const composerProjectContextSchema = z
  .object({
    name: boundedNameSchema,
    tempo: z.number().min(20).max(300),
    key: z.enum(NOTE_NAMES),
    scale: z.string().min(1).max(64),
    barRange: barRangeSchema.nullable(),
    selectedTrackIds: z.array(boundedIdSchema).max(32),
    tracks: z.array(trackSummarySchema).max(64),
    tracksTruncated: z.boolean(),
    selectedTracksTruncated: z.boolean(),
    scopeFingerprint: z.string().min(1).max(512),
    scopedOverview: scopedOverviewSchema,
    midiExcerpt: z.array(midiTrackExcerptSchema).max(16),
    midiExcerptTracksTruncated: z.boolean(),
    midiExcerptNotesTruncated: z.boolean(),
  })
  .strict();

export type ComposerProjectContext = z.infer<typeof composerProjectContextSchema>;
export type TrackSummary = z.infer<typeof trackSummarySchema>;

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

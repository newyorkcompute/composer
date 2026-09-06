import { z } from "zod";

import {
  barRangeSchema,
  beatSpanSchema,
  boundedIdSchema,
  boundedNameSchema,
  boundedSectionNameSchema,
  clipBeatSpanSchema,
  finiteBeatSchema,
} from "./agent-bounds";

export const scopedBeatRangeSchema = beatSpanSchema;

export const scopedMidiStatsSchema = z
  .object({
    noteCountInScope: z.number().int().min(0),
    selectedNoteCount: z.number().int().min(0),
    pitchMin: z.number().int().min(0).max(127).nullable(),
    pitchMax: z.number().int().min(0).max(127).nullable(),
    velocityMin: z.number().int().min(1).max(127).nullable(),
    velocityMax: z.number().int().min(1).max(127).nullable(),
    velocityAvg: z.number().int().min(1).max(127).nullable(),
    truncated: z.boolean(),
  })
  .strict();

export const scopedClipSummarySchema = z
  .object({
    clipId: boundedIdSchema,
    name: boundedNameSchema,
    kind: z.enum(["midi", "audio"]),
    trackId: boundedIdSchema,
    trackName: boundedNameSchema,
    startBeat: finiteBeatSchema,
    endBeat: finiteBeatSchema,
    durationBeats: z.number().finite().min(0).max(1_000_000),
    overlapStartBeat: finiteBeatSchema,
    overlapEndBeat: finiteBeatSchema,
    overlapBarRange: barRangeSchema.nullable(),
    scopeHasOverlap: z.boolean(),
    selected: z.boolean(),
    midiStats: scopedMidiStatsSchema.nullable(),
  })
  .strict()
  .refine((value) => value.endBeat >= value.startBeat, {
    message: "clip endBeat must be >= startBeat",
  })
  .refine((value) => value.overlapEndBeat >= value.overlapStartBeat, {
    message: "overlap endBeat must be >= startBeat",
  });

export const scopedSectionSummarySchema = z
  .object({
    sectionId: boundedIdSchema,
    name: boundedSectionNameSchema,
    startBar: z.number().int().min(0),
    endBar: z.number().int().min(1),
  })
  .strict()
  .refine((value) => value.endBar > value.startBar, {
    message: "section endBar must exceed startBar",
  });

export const scopedOverviewSchema = z
  .object({
    scopeKind: z.enum(["barRange", "clipSpan", "fullProject"]),
    scopeHasOverlap: z.boolean(),
    barRange: barRangeSchema.nullable(),
    beatRange: scopedBeatRangeSchema.nullable(),
    clipSummaries: z.array(scopedClipSummarySchema).max(8),
    clipSummariesTruncated: z.boolean(),
    sectionSummaries: z.array(scopedSectionSummarySchema).max(4),
    sectionSummariesTruncated: z.boolean(),
  })
  .strict();

export type ScopedBeatRange = z.infer<typeof scopedBeatRangeSchema>;
export type ScopedMidiStats = z.infer<typeof scopedMidiStatsSchema>;
export type ScopedClipSummary = z.infer<typeof scopedClipSummarySchema>;
export type ScopedSectionSummary = z.infer<typeof scopedSectionSummarySchema>;
export type ScopedOverview = z.infer<typeof scopedOverviewSchema>;

export { clipBeatSpanSchema };

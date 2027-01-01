import { z } from "zod";

import { NOTE_NAMES } from "@composer/song/music-theory";
import {
  barRangeSchema,
  boundedIdSchema,
  boundedNameSchema,
  finiteBeatSchema,
  MAX_CONTEXT_PLUGINS,
  midiExcerptNoteSchema,
} from "./agent-bounds";
import { scopedOverviewSchema } from "./scoped-overview-schema";
import { timeSignatureLabelSchema } from "@composer/song/time-signature";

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

export const composerProjectContextSchema = z
  .object({
    name: boundedNameSchema,
    tempo: z.number().min(20).max(300),
    timeSignature: timeSignatureLabelSchema,
    key: z.enum(NOTE_NAMES),
    scale: z.string().min(1).max(64),
    barRange: barRangeSchema.nullable(),
    /** Missing from apps before 0.1.9. */
    lengthBars: z.number().int().min(1).optional(),
    /** From the first clip to the end of the last one. Left out when there are none. */
    musicBarRange: barRangeSchema.optional(),
    selectedTrackIds: z.array(boundedIdSchema).max(32),
    tracks: z.array(trackSummarySchema).max(64),
    tracksTruncated: z.boolean(),
    selectedTracksTruncated: z.boolean(),
    scopeFingerprint: z.string().min(1).max(512),
    scopedOverview: scopedOverviewSchema,
    midiExcerpt: z.array(midiTrackExcerptSchema).max(16),
    midiExcerptTracksTruncated: z.boolean(),
    midiExcerptNotesTruncated: z.boolean(),
    /** Where the playhead was when the user wrote the message. */
    playheadBeat: finiteBeatSchema.optional(),
    /** The plugins on this computer that can play a MIDI track. Left out when there are none. */
    plugins: z.array(boundedNameSchema).min(1).max(MAX_CONTEXT_PLUGINS).optional(),
    /** The ones that can go among a channel's effects. Left out when there are none. */
    effectPlugins: z.array(boundedNameSchema).min(1).max(MAX_CONTEXT_PLUGINS).optional(),
    /** Set when the song has an effect from buildEffect. */
    hasBuiltEffects: z.literal(true).optional(),
    /** Apps without it are from before the recorded drum kits, and refuse their names. */
    hasRecordedKits: z.literal(true).optional(),
  })
  .strict();

export type ComposerProjectContext = z.infer<typeof composerProjectContextSchema>;
export type TrackSummary = z.infer<typeof trackSummarySchema>;

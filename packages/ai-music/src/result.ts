import { z } from "zod";

import type { MusicGenerationSuccessMetadata } from "@composer/song/music-generation-provenance";

export const MAX_TIMED_SECTIONS = 100;

const sectionTimeSchema = z.number().int().min(0).max(600_000);

/** A verse, chorus or other section of a song, timed from the start of its audio. */
export const timedSectionSchema = z.object({
  name: z.string().min(1),
  startMs: sectionTimeSchema,
  /** Left out when the section lasts until the next one, or until the song ends. */
  endMs: sectionTimeSchema.optional(),
});

export type TimedSection = z.infer<typeof timedSectionSchema>;

export interface MusicGenerationResult {
  audio: Uint8Array;
  metadata: MusicGenerationSuccessMetadata;
  /** Only when the service says when each section plays. */
  sections?: TimedSection[];
  streamMetrics?: {
    audioChunkCount: number;
    decodedAudioBytes: number;
  };
}

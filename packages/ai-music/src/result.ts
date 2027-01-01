import { z } from "zod";

import type { MusicGenerationSuccessMetadata } from "@composer/song/music-generation-provenance";

/** A song with a longer name for a section could not be saved. */
const MAX_SECTION_NAME_LENGTH = 200;

const sectionTimeSchema = z.number().int().min(0).max(600_000);

/** A verse, chorus or other section of a song, timed from the start of its audio. */
const timedSectionSchema = z.object({
  name: z.string().trim().min(1).max(MAX_SECTION_NAME_LENGTH),
  startMs: sectionTimeSchema,
  /** Left out when the section lasts until the next one, or until the song ends. */
  endMs: sectionTimeSchema.optional(),
});

export const timedSectionsSchema = z.array(timedSectionSchema).min(1).max(100);

export type TimedSection = z.infer<typeof timedSectionSchema>;

/** The sections of a song, or undefined when their times can't be right. */
export function parseTimedSections(sections: TimedSection[] | undefined): TimedSection[] | undefined {
  const { data } = timedSectionsSchema.safeParse(sections);
  const areInOrder = data?.every(
    ({ startMs, endMs }, index) =>
      startMs >= (data[index - 1]?.startMs ?? 0) && (endMs === undefined || endMs > startMs),
  );
  return areInOrder ? data : undefined;
}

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

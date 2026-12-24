import { z } from "zod";

/** A day. Longer than any file that can be imported or recorded. */
const MAX_FILE_SECONDS = 86_400;

export const MAX_TIMED_HITS = 10_000;

const secondsSchema = z.number().finite().min(0).max(MAX_FILE_SECONDS);

/** One hit in a recording, in seconds of its file, and the place it plays instead. */
const timedHitSchema = z.object({
  at: secondsSchema,
  to: secondsSchema,
  /** Placed by the user, so tightening the whole recording leaves it there. */
  byHand: z.literal(true).optional(),
});

export type TimedHit = z.infer<typeof timedHitSchema>;

/**
 * Moved hits of a recording. The sound between two hits stretches to fit, so the
 * file keeps its length, and everything else about a clip can ignore this.
 */
export const clipTimingSchema = z.object({
  fileSeconds: secondsSchema.positive(),
  /** How far every hit was pulled to the grid: 0 is as played, 1 is on the grid. */
  tightened: z.number().finite().min(0).max(1),
  hits: z
    .array(timedHitSchema)
    .max(MAX_TIMED_HITS)
    .refine(
      (hits) =>
        hits.every(
          (hit, index) =>
            index === 0 || (hit.at > hits[index - 1]!.at && hit.to > hits[index - 1]!.to),
        ),
      { message: "hits must stay in order" },
    ),
});

export type ClipTiming = z.infer<typeof clipTimingSchema>;

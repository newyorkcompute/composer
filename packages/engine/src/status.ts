import { z } from "zod";

const positionSchema = z.object({
  /** The playback this is about, or 0 before the first. */
  play: z.number(),
  /** Of the score being heard. */
  revision: z.number(),
  /** False once that playback has reached the end. */
  isPlaying: z.boolean(),
  /** The song frame that playback started from. A new tempo or cycle starts it anew. */
  startFrame: z.number(),
  /** When that frame is heard, in milliseconds since 1970. */
  startsAtMs: z.number(),
});

/** What the engine reports about 60 times a second, as one line of JSON. */
export const engineStatusSchema = z.object({
  position: positionSchema,
  levels: z
    .object({
      /** Of the newest score, which may not be heard yet. */
      revision: z.number(),
      /** The loudest sample, left and right, since the last report: tracks first, then groups. */
      peaks: z.array(z.tuple([z.number(), z.number()])),
    })
    .optional(),
});

export type EngineStatus = z.infer<typeof engineStatusSchema>;

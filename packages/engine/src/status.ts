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

/** Sent when something happens to a plugin. */
export const pluginReportSchema = z.object({
  plugin: z.union([
    /** All its settings, as base64, once they have changed. */
    z.object({ id: z.number(), state: z.string() }),
    /** How late its sound comes, once that isn't zero, and whenever it changes. */
    z.object({ id: z.number(), latencySeconds: z.number().nonnegative() }),
    /** It could not be loaded, or it was, but its window could not be opened. */
    z.object({ id: z.number(), problem: z.string(), isLoaded: z.boolean() }),
  ]),
});

export type PluginReport = z.infer<typeof pluginReportSchema>["plugin"];

/** Any line the engine writes. */
export const engineReportSchema = z.union([engineStatusSchema, pluginReportSchema]);

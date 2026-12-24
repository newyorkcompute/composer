import { z } from "zod";
import {
  createTrackInsert,
  defaultInsertParams,
  insertParamsSchema,
  type TrackInsert,
  type TrackInserts,
} from "./track-inserts";

const bypass = z.boolean();
const bandDb = z.number().finite().min(-12).max(12);

/** Projects up to v11 had exactly one EQ, compressor and reverb on each track, in that order. */
export const legacyTrackInsertsSchema = z
  .object({
    eq: z.object({ bypass, lowDb: bandDb, midDb: bandDb, highDb: bandDb }).strict(),
    compressor: insertParamsSchema("compressor").extend({ bypass }),
    reverb: insertParamsSchema("reverb").extend({ bypass }),
  })
  .strict();

export type LegacyTrackInserts = z.infer<typeof legacyTrackInsertsSchema>;

export const DEFAULT_LEGACY_TRACK_INSERTS: LegacyTrackInserts = {
  eq: { bypass: true, lowDb: 0, midDb: 0, highDb: 0 },
  compressor: { bypass: true, ...defaultInsertParams("compressor") },
  reverb: { bypass: true, ...defaultInsertParams("reverb") },
};

/** The old EQ split the sound at 400 Hz and 2.5 kHz. These bands come closest to it. */
function migrateEq({ bypass, lowDb, midDb, highDb }: LegacyTrackInserts["eq"]): TrackInsert {
  return {
    ...createTrackInsert("eq", "eq"),
    bypass,
    lowHz: 400,
    lowDb,
    highMidHz: 1000,
    highMidDb: midDb,
    highMidQ: 0.5,
    highHz: 2500,
    highDb,
  };
}

/** Keep the effects that were on, and the settings of any that were changed and then turned off. */
export function migrateLegacyTrackInserts(legacy: LegacyTrackInserts): TrackInserts {
  const wasUsed = (slot: keyof LegacyTrackInserts) => {
    const defaults: Record<string, unknown> = DEFAULT_LEGACY_TRACK_INSERTS[slot];
    return Object.entries(legacy[slot]).some(([name, value]) => value !== defaults[name]);
  };
  const devices: Record<keyof LegacyTrackInserts, TrackInsert> = {
    eq: migrateEq(legacy.eq),
    compressor: { id: "compressor", type: "compressor", ...legacy.compressor },
    reverb: { id: "reverb", type: "reverb", ...legacy.reverb },
  };
  return (["eq", "compressor", "reverb"] as const).filter(wasUsed).map((slot) => devices[slot]);
}

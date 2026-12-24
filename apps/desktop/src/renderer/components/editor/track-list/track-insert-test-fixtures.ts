import type { Track } from "@composer/song";
import { withDefaultTrackInserts } from "@composer/song/test-fixtures";
import type { InstrumentId } from "@composer/song/instruments";
import {
  createDefaultTrackInserts,
  type TrackInserts,
} from "@composer/song/track-inserts";

/** MIDI track fixture for insert UI tests. */
export function createMidiTrackFixture(
  overrides: {
    id?: string;
    inserts?: TrackInserts;
    locked?: boolean;
    name?: string;
  } = {},
): Track {
  return {
    ...withDefaultTrackInserts({
      id: overrides.id ?? "trk-test",
      name: overrides.name ?? "Lead",
      kind: "midi" as const,
      instrumentId: "square-lead" as InstrumentId,
      mute: false,
      solo: false,
      volume: 0.8,
      pan: 0,
      locked: overrides.locked ?? false,
      clips: [],
    }),
    inserts: overrides.inserts ?? createDefaultTrackInserts(),
  };
}

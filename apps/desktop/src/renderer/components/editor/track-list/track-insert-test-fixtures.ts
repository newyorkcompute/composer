import type { Track } from "@/lib/project";
import { withDefaultTrackInserts } from "@/lib/project/test-fixtures";
import type { InstrumentId } from "@/lib/audio/instruments";
import type { PluginRackInstance } from "@composer/desktop/shared/plugins";
import {
  createDefaultTrackInserts,
  type TrackInserts,
} from "@composer/desktop/shared/track-inserts";

/** MIDI track fixture for insert UI tests. */
export function createMidiTrackFixture(
  overrides: {
    id?: string;
    inserts?: TrackInserts;
    fxRack?: PluginRackInstance[];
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
    fxRack: overrides.fxRack ?? [],
  };
}

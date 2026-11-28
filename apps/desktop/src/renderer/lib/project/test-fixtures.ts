import type { AudioTrack, MidiTrack } from "./types";
import { createDefaultTrackInserts } from "@composer/desktop/shared/track-inserts";
import { createDefaultTrackAutomation } from "@composer/desktop/shared/track-automation";
import { createDefaultTrackSends } from "@composer/desktop/shared/track-sends";

type SourceTrackFixture = Omit<MidiTrack | AudioTrack, "inserts" | "automation" | "sends">;

/** Attach fresh default inserts, automation, and empty sends to a midi/audio fixture. */
export function withDefaultTrackInserts<T extends SourceTrackFixture>(
  track: T,
): T & {
  inserts: ReturnType<typeof createDefaultTrackInserts>;
  automation: ReturnType<typeof createDefaultTrackAutomation>;
  sends: ReturnType<typeof createDefaultTrackSends>;
} {
  return {
    ...track,
    inserts: createDefaultTrackInserts(),
    automation: createDefaultTrackAutomation(),
    sends: createDefaultTrackSends(),
  };
}

/** Local audio track fixture for tests that need audio selection without DEMO_PROJECT vocals. */
export const DEMO_AUDIO_TRACK = withDefaultTrackInserts({
  id: "trk-vox",
  name: "Vocals",
  kind: "audio" as const,
  mute: false,
  solo: false,
  volume: 0.75,
  pan: 0,
  locked: false,
  clips: [],
}) satisfies AudioTrack;

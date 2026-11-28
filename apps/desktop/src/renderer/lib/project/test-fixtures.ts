import type { AudioTrack, Track } from "./types";
import { createDefaultTrackInserts } from "@composer/desktop/shared/track-inserts";
import { createDefaultTrackAutomation } from "@composer/desktop/shared/track-automation";
import { createDefaultFxRack } from "@composer/desktop/shared/plugins";

/** Attach fresh default inserts and automation to a partial track fixture for tests. */
export function withDefaultTrackInserts<T extends Omit<Track, "inserts" | "automation" | "fxRack">>(
  track: T,
): T & {
  inserts: ReturnType<typeof createDefaultTrackInserts>;
  automation: ReturnType<typeof createDefaultTrackAutomation>;
  fxRack: ReturnType<typeof createDefaultFxRack>;
} {
  return {
    ...track,
    inserts: createDefaultTrackInserts(),
    automation: createDefaultTrackAutomation(),
    fxRack: createDefaultFxRack(),
    ...(track.kind === "midi" ? { instrumentPluginId: null } : {}),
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

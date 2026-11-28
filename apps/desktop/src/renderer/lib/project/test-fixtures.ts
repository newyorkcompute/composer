import type { AudioTrack, Track } from "./types";
import { createDefaultTrackInserts } from "@composer/desktop/shared/track-inserts";
import { createDefaultTrackAutomation } from "@composer/desktop/shared/track-automation";
import { createDefaultTrackSends } from "@composer/desktop/shared/track-sends";

/** Attach fresh default inserts and automation to a partial track fixture for tests. */
export function withDefaultTrackInserts<T extends Omit<Track, "inserts" | "automation" | "sends">>(
  track: T,
): T & {
  inserts: ReturnType<typeof createDefaultTrackInserts>;
  automation: ReturnType<typeof createDefaultTrackAutomation>;
} & (T extends { kind: "midi" | "audio" } ? { sends: ReturnType<typeof createDefaultTrackSends> } : object) {
  const base = {
    ...track,
    inserts: createDefaultTrackInserts(),
    automation: createDefaultTrackAutomation(),
  };
  if (track.kind === "midi" || track.kind === "audio") {
    return {
      ...base,
      sends: createDefaultTrackSends(),
    } as T & {
      inserts: ReturnType<typeof createDefaultTrackInserts>;
      automation: ReturnType<typeof createDefaultTrackAutomation>;
    } & (T extends { kind: "midi" | "audio" }
      ? { sends: ReturnType<typeof createDefaultTrackSends> }
      : object);
  }
  return base as T & {
    inserts: ReturnType<typeof createDefaultTrackInserts>;
    automation: ReturnType<typeof createDefaultTrackAutomation>;
  } & (T extends { kind: "midi" | "audio" } ? { sends: ReturnType<typeof createDefaultTrackSends> } : object);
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
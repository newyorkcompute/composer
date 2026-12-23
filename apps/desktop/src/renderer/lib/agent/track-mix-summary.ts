import { linearTrackVolumeToDb } from "@/lib/audio/track-volume";
import type { Track, TrackAutomationTargetV11 } from "@/lib/project/types";
import { getAutomationLane } from "@composer/desktop/shared/track-automation";
import { activeInserts, type TrackInserts } from "@composer/desktop/shared/track-inserts";

export interface TrackMixSummary {
  volumeDb: number;
  pan: number;
  /** Only the effects that are on, in the order the sound runs through them. */
  effects: TrackInserts;
  /** What an automation curve controls, so the fader does not. */
  automated: TrackAutomationTargetV11[];
}

export function isAutomated(track: Track, target: TrackAutomationTargetV11): boolean {
  const lane = getAutomationLane(track.automation, target);
  return Boolean(lane?.enabled && lane.points.length > 0);
}

/** A track's mix in the units the chat agent uses. */
export function summarizeTrackMix(track: Track): TrackMixSummary {
  return {
    volumeDb: Math.round(linearTrackVolumeToDb(track.volume) * 10) / 10,
    pan: track.pan,
    effects: activeInserts(track.inserts),
    automated: (["track.volume", "track.pan"] as const).filter((target) =>
      isAutomated(track, target),
    ),
  };
}

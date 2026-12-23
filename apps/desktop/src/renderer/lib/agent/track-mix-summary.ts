import { linearTrackVolumeToDb } from "@/lib/audio/track-volume";
import type { Track, TrackAutomationTargetV11 } from "@/lib/project/types";
import { getAutomationLane } from "@composer/desktop/shared/track-automation";
import {
  TRACK_INSERT_SLOT_ORDER,
  type TrackInserts,
} from "@composer/desktop/shared/track-inserts";

export interface TrackMixSummary {
  volumeDb: number;
  pan: number;
  /** Only the effects that are on. */
  effects: Partial<TrackInserts>;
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
    effects: Object.fromEntries(
      TRACK_INSERT_SLOT_ORDER.filter((slot) => !track.inserts[slot].bypass).map(
        (slot) => [slot, track.inserts[slot]],
      ),
    ),
    automated: (["track.volume", "track.pan"] as const).filter((target) =>
      isAutomated(track, target),
    ),
  };
}

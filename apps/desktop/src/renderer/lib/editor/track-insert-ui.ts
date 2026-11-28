import {
  TRACK_INSERT_SLOT_LABELS,
  TRACK_INSERT_SLOT_ORDER,
  type TrackInserts,
} from "@composer/desktop/shared/track-inserts";

/** Count non-bypassed classic insert slots on a track. */
export function countEnabledTrackInserts(inserts: TrackInserts): number {
  return TRACK_INSERT_SLOT_ORDER.filter((slot) => !inserts[slot].bypass).length;
}

/** Human-readable fixed chain order for popover headers. */
export function trackInsertChainHeading(): string {
  return `${TRACK_INSERT_SLOT_ORDER.map((slot) => TRACK_INSERT_SLOT_LABELS[slot]).join(" → ")} → Plugins`;
}

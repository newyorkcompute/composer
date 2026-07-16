import type { Beat } from "@/lib/project";
import { cycleRangeLength, type CycleBeatRange } from "@/lib/editor/cycle-range-edit";

export type { CycleBeatRange } from "@/lib/editor/cycle-range-edit";

export type CycleBoundary = "start" | "end";

export interface ClipScheduleWindow {
  timelineStartBeat: Beat;
  durationBeats: Beat;
  clipOffsetBeats: Beat;
}

const BOUNDARY_EPSILON = 1e-9;

/** Beats of content to schedule ahead of the playhead. */
export const PLAYBACK_LOOKAHEAD_BEATS = 8;
/** Refill this many beats before the scheduled window ends. */
export const PLAYBACK_REFILL_LEAD_BEATS = 2;

export function playbackLookaheadWindowEnd(
  scheduleFromBeat: Beat,
  contentHorizonBeat: Beat,
  lookaheadBeats = PLAYBACK_LOOKAHEAD_BEATS,
): Beat {
  if (lookaheadBeats <= 0 || contentHorizonBeat <= scheduleFromBeat) {
    return scheduleFromBeat;
  }
  return Math.min(contentHorizonBeat, scheduleFromBeat + lookaheadBeats);
}

export function isBeatInsideCycle(beat: Beat, cycleRange: CycleBeatRange): boolean {
  return beat >= cycleRange.startBeat && beat < cycleRange.endBeat - BOUNDARY_EPSILON;
}

export function resolvePlaybackStartBeat(
  requestedBeat: Beat,
  cycleEnabled: boolean,
  cycleRange: CycleBeatRange | null,
): Beat {
  if (!cycleEnabled || !cycleRange) return requestedBeat;
  if (isBeatInsideCycle(requestedBeat, cycleRange)) return requestedBeat;
  return cycleRange.startBeat;
}

/** Play/Space transport start beat — always loop start when cycle is on. */
export function resolveTransportPlayStartBeat(
  playheadBeat: Beat,
  cycleEnabled: boolean,
  cycleRange: CycleBeatRange | null,
): Beat {
  if (cycleEnabled && cycleRange) return cycleRange.startBeat;
  return playheadBeat;
}

export function activeCycleBoundary(
  beat: Beat,
  cycleRange: CycleBeatRange,
): CycleBoundary | null {
  if (beat <= cycleRange.startBeat + BOUNDARY_EPSILON) return "start";
  if (beat >= cycleRange.endBeat - BOUNDARY_EPSILON) return "end";
  return null;
}

export function normalizeBeatToCycle(beat: Beat, cycleRange: CycleBeatRange): Beat {
  const length = cycleRangeLength(cycleRange);
  if (length <= 0) return beat;

  let relative = beat - cycleRange.startBeat;
  relative = ((relative % length) + length) % length;
  return cycleRange.startBeat + relative;
}

export function wrapBeatAtCycleEnd(beat: Beat, cycleRange: CycleBeatRange): Beat {
  if (beat < cycleRange.endBeat - BOUNDARY_EPSILON) return beat;
  return normalizeBeatToCycle(beat, cycleRange);
}

export function remainingDurationBeforeCycleEnd(
  currentBeat: Beat,
  cycleRange: CycleBeatRange,
): Beat {
  return Math.max(0, cycleRange.endBeat - currentBeat);
}

export function playbackScheduleHorizonBeat(
  playbackStartBeat: Beat,
  cycleEnabled: boolean,
  cycleRange: CycleBeatRange | null,
  projectEndBeat: Beat,
): Beat {
  if (cycleEnabled && cycleRange) {
    return Math.max(playbackStartBeat, cycleRange.endBeat);
  }
  return Math.max(playbackStartBeat, projectEndBeat);
}

export function clipScheduleWindowsForPlayback(
  clipStartBeat: Beat,
  clipDurationBeats: Beat,
  playbackStartBeat: Beat,
  scheduleHorizonBeat: Beat,
  cycleEnabled: boolean,
  cycleRange: CycleBeatRange | null,
): ClipScheduleWindow[] {
  if (clipDurationBeats <= 0 || scheduleHorizonBeat <= playbackStartBeat) {
    return [];
  }

  const clipEndBeat = clipStartBeat + clipDurationBeats;
  const windowStart = Math.max(clipStartBeat, playbackStartBeat);
  const uncappedEnd = Math.min(clipEndBeat, scheduleHorizonBeat);

  let windowEnd = uncappedEnd;
  if (cycleEnabled && cycleRange) {
    windowEnd = Math.min(windowEnd, cycleRange.endBeat);
  }

  if (windowStart >= windowEnd - BOUNDARY_EPSILON) {
    return [];
  }

  return [
    {
      timelineStartBeat: windowStart,
      durationBeats: windowEnd - windowStart,
      clipOffsetBeats: windowStart - clipStartBeat,
    },
  ];
}

export function clipOverlapsCycleBoundary(
  clipStartBeat: Beat,
  clipDurationBeats: Beat,
  cycleRange: CycleBeatRange,
): boolean {
  const clipEndBeat = clipStartBeat + clipDurationBeats;
  const crossesEnd =
    clipStartBeat < cycleRange.endBeat - BOUNDARY_EPSILON &&
    clipEndBeat > cycleRange.endBeat + BOUNDARY_EPSILON;
  const crossesStart =
    clipStartBeat < cycleRange.startBeat - BOUNDARY_EPSILON &&
    clipEndBeat > cycleRange.startBeat + BOUNDARY_EPSILON;
  return crossesEnd || crossesStart;
}

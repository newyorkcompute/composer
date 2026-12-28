import type { BarRange, Beat } from "@composer/song";
import {
  snapBeatForMode,
  snapBeatsForMode,
  type SnapMode,
} from "@composer/song/clip-edit";


export const DEFAULT_CYCLE_BAR_COUNT = 4;
export const CYCLE_RANGE_HORIZONTAL_DRAG_THRESHOLD_PX = 3;
const BAR_LINE_PULL_PX = 10;
/** Must match the --editor-cycle-lane-height CSS variable. */
export const CYCLE_LANE_HEIGHT_PX = 24;

/** True when horizontal pointer movement exceeds the click-vs-drag threshold. */
export function hasExceededCycleRangeHorizontalDragThreshold(
  startClientX: number,
  currentClientX: number,
  threshold = CYCLE_RANGE_HORIZONTAL_DRAG_THRESHOLD_PX,
): boolean {
  return Math.abs(currentClientX - startClientX) >= threshold;
}

export interface CycleBeatRange {
  startBeat: Beat;
  endBeat: Beat;
}

export interface CycleRangeContext {
  beatsPerBar: number;
  projectEndBeat: Beat;
  snapMode: SnapMode;
}

export function cycleRangeLength(range: CycleBeatRange): Beat {
  return Math.max(0, range.endBeat - range.startBeat);
}

/** Convert cycle beats to bars that fully cover the cycle. */
export function cycleRangeToBarRange(
  range: CycleBeatRange,
  beatsPerBar: number,
): BarRange {
  const startBar = Math.floor(range.startBeat / beatsPerBar);
  const endBar = Math.max(startBar + 1, Math.ceil(range.endBeat / beatsPerBar));
  return { startBar, endBar };
}

/** Convert bar range to exact bar-edge cycle beats. */
export function barRangeToCycleRange(
  barRange: BarRange,
  beatsPerBar: number,
): CycleBeatRange {
  return {
    startBeat: barRange.startBar * beatsPerBar,
    endBeat: barRange.endBar * beatsPerBar,
  };
}

export function cycleRangesOverlap(a: CycleBeatRange, b: CycleBeatRange): boolean {
  return a.startBeat < b.endBeat && b.startBeat < a.endBeat;
}

export function minCycleBeats(snapMode: SnapMode, beatsPerBar: number): Beat {
  return snapBeatsForMode(snapMode, beatsPerBar) ?? 1;
}

export function createDefaultCycleRange(
  playheadBeat: Beat,
  context: CycleRangeContext,
): CycleBeatRange {
  const { beatsPerBar, projectEndBeat, snapMode } = context;
  const desiredLength = DEFAULT_CYCLE_BAR_COUNT * beatsPerBar;
  const minLength = minCycleBeats(snapMode, beatsPerBar);
  const maxEnd = Math.max(0, projectEndBeat);

  let startBeat = snapBeatForMode(playheadBeat, snapMode, beatsPerBar);
  let endBeat = startBeat + desiredLength;

  if (endBeat > maxEnd) {
    endBeat = maxEnd;
    startBeat = endBeat - desiredLength;
  }

  if (startBeat < 0) {
    startBeat = 0;
    endBeat = Math.min(maxEnd, desiredLength);
  }

  if (endBeat - startBeat < minLength) {
    endBeat = Math.min(maxEnd, startBeat + minLength);
    if (endBeat - startBeat < minLength) {
      startBeat = Math.max(0, endBeat - minLength);
    }
  }

  return clampCycleRange(
    {
      startBeat: snapBeatForMode(startBeat, snapMode, beatsPerBar),
      endBeat: snapBeatForMode(endBeat, snapMode, beatsPerBar),
    },
    context,
  );
}

/**
 * Draw a new cycle range between a fixed anchor and the current pointer beat.
 * Works in either direction; both edges snap and the result is clamped to the
 * project with the minimum cycle length enforced.
 */
export function drawCycleRange(
  anchorBeat: Beat,
  pointerBeat: Beat,
  context: CycleRangeContext,
): CycleBeatRange {
  const start = Math.min(anchorBeat, pointerBeat);
  const end = Math.max(anchorBeat, pointerBeat);
  return clampCycleRange(
    {
      startBeat: snapBeatForMode(start, context.snapMode, context.beatsPerBar),
      endBeat: snapBeatForMode(end, context.snapMode, context.beatsPerBar),
    },
    context,
  );
}

/**
 * The bar line, if the pointer is close enough to mean it. A loop that starts one
 * grid step late skips the first hit, and on screen that is only a few pixels.
 */
export function pullToBarLine(
  beat: Beat,
  pixelsPerBeat: number,
  { beatsPerBar, snapMode }: CycleRangeContext,
): Beat {
  if (snapMode === "off") return beat;
  const barLine = Math.round(beat / beatsPerBar) * beatsPerBar;
  return Math.abs(beat - barLine) * pixelsPerBeat <= BAR_LINE_PULL_PX ? barLine : beat;
}

export function resizeCycleRangeStart(
  range: CycleBeatRange,
  rawStartBeat: Beat,
  context: CycleRangeContext,
): CycleBeatRange {
  const snappedStart = snapBeatForMode(rawStartBeat, context.snapMode, context.beatsPerBar);
  const minLength = minCycleBeats(context.snapMode, context.beatsPerBar);
  const maxStart = Math.max(0, range.endBeat - minLength);

  return clampCycleRange(
    {
      startBeat: clampBeat(snappedStart, 0, maxStart),
      endBeat: range.endBeat,
    },
    context,
  );
}

export function resizeCycleRangeEnd(
  range: CycleBeatRange,
  rawEndBeat: Beat,
  context: CycleRangeContext,
): CycleBeatRange {
  const snappedEnd = snapBeatForMode(rawEndBeat, context.snapMode, context.beatsPerBar);
  const minLength = minCycleBeats(context.snapMode, context.beatsPerBar);
  const minEnd = range.startBeat + minLength;
  const maxEnd = Math.max(0, context.projectEndBeat);

  return clampCycleRange(
    {
      startBeat: range.startBeat,
      endBeat: clampBeat(snappedEnd, minEnd, maxEnd),
    },
    context,
  );
}

export function moveCycleRange(
  range: CycleBeatRange,
  rawDeltaBeats: Beat,
  context: CycleRangeContext,
): CycleBeatRange {
  const length = cycleRangeLength(range);
  if (length <= 0) return range;

  const snappedStart = snapBeatForMode(
    range.startBeat + rawDeltaBeats,
    context.snapMode,
    context.beatsPerBar,
  );
  const maxStart = Math.max(0, context.projectEndBeat - length);
  const startBeat = clampBeat(snappedStart, 0, maxStart);

  return {
    startBeat,
    endBeat: startBeat + length,
  };
}

export function reconcileCycleRangeForProjectChange(
  previous: {
    projectId: string;
    lengthBars: number;
    beatsPerBar: number;
  },
  next: {
    projectId: string;
    lengthBars: number;
    beatsPerBar: number;
  },
  currentRange: CycleBeatRange | null,
  snapMode: SnapMode,
): { range: CycleBeatRange | null; resetCycle: boolean } {
  if (previous.projectId !== next.projectId) {
    return { range: null, resetCycle: true };
  }

  if (!currentRange) {
    return { range: null, resetCycle: false };
  }

  if (
    previous.lengthBars === next.lengthBars &&
    previous.beatsPerBar === next.beatsPerBar
  ) {
    return { range: currentRange, resetCycle: false };
  }

  // A loop that kept its beats would end in the middle of one of the new bars.
  const range =
    previous.beatsPerBar === next.beatsPerBar
      ? currentRange
      : barRangeToCycleRange(
          cycleRangeToBarRange(currentRange, next.beatsPerBar),
          next.beatsPerBar,
        );
  const clamped = clampCycleRange(range, {
    beatsPerBar: next.beatsPerBar,
    projectEndBeat: next.lengthBars * next.beatsPerBar,
    snapMode,
  });
  // A new range would select its bars again.
  const isUnchanged =
    clamped.startBeat === currentRange.startBeat && clamped.endBeat === currentRange.endBeat;
  return { range: isUnchanged ? currentRange : clamped, resetCycle: false };
}

export function snapCycleRange(
  range: CycleBeatRange,
  context: CycleRangeContext,
): CycleBeatRange {
  return clampCycleRange(
    {
      startBeat: snapBeatForMode(range.startBeat, context.snapMode, context.beatsPerBar),
      endBeat: snapBeatForMode(range.endBeat, context.snapMode, context.beatsPerBar),
    },
    context,
  );
}

export function clampCycleRange(
  range: CycleBeatRange,
  context: CycleRangeContext,
): CycleBeatRange {
  const minLength = minCycleBeats(context.snapMode, context.beatsPerBar);
  const maxEnd = Math.max(0, context.projectEndBeat);

  let startBeat = clampBeat(range.startBeat, 0, maxEnd);
  let endBeat = clampBeat(range.endBeat, 0, maxEnd);

  if (endBeat < startBeat) {
    endBeat = startBeat;
  }

  if (endBeat - startBeat < minLength) {
    endBeat = Math.min(maxEnd, startBeat + minLength);
    if (endBeat - startBeat < minLength) {
      startBeat = Math.max(0, endBeat - minLength);
    }
  }

  return { startBeat, endBeat };
}

function clampBeat(value: Beat, min: Beat, max: Beat): Beat {
  return Math.min(max, Math.max(min, value));
}

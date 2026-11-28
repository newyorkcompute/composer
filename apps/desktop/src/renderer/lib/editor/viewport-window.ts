import { pxToBeat } from "./zoom";

export const DEFAULT_OVERSCAN_BARS = 2;

export type BeatRange = {
  startBeat: number;
  endBeat: number;
};

export type BarRange = {
  startBar: number;
  endBar: number;
};

export type IndexRange = {
  startIndex: number;
  endIndex: number;
};

/** Visible beat span from horizontal scroll, padded by overscan and optionally clamped. */
export function visibleBeatRange(
  scrollLeft: number,
  viewportWidth: number,
  pixelsPerBeat: number,
  overscanBeats: number,
  maxBeat?: number,
): BeatRange {
  if (pixelsPerBeat <= 0) {
    return maxBeat !== undefined
      ? { startBeat: 0, endBeat: maxBeat }
      : { startBeat: 0, endBeat: 0 };
  }

  const rawStart = pxToBeat(scrollLeft, pixelsPerBeat) - overscanBeats;
  const rawEnd = pxToBeat(scrollLeft + viewportWidth, pixelsPerBeat) + overscanBeats;

  return {
    startBeat: Math.max(0, rawStart),
    endBeat: maxBeat !== undefined ? Math.min(maxBeat, rawEnd) : rawEnd,
  };
}

/** Bar indices [startBar, endBar) intersecting the horizontal viewport (+ overscan). */
export function visibleBarRange(
  scrollLeft: number,
  viewportWidth: number,
  pixelsPerBeat: number,
  beatsPerBar: number,
  lengthBars: number,
  overscanBars = DEFAULT_OVERSCAN_BARS,
): BarRange {
  if (lengthBars <= 0) {
    return { startBar: 0, endBar: 0 };
  }

  const maxBeat = lengthBars * beatsPerBar;
  const { startBeat, endBeat } = visibleBeatRange(
    scrollLeft,
    viewportWidth,
    pixelsPerBeat,
    overscanBars * beatsPerBar,
    maxBeat,
  );

  return {
    startBar: Math.max(0, Math.floor(startBeat / beatsPerBar)),
    endBar: Math.min(lengthBars, Math.ceil(endBeat / beatsPerBar)),
  };
}

export function barRangeLength(range: BarRange): number {
  return Math.max(0, range.endBar - range.startBar);
}

/** Visible item index span [startIndex, endIndex) for vertical virtual lists. */
export function visibleIndexRange(
  scrollTop: number,
  viewportHeight: number,
  itemHeight: number,
  itemCount: number,
  overscanItems: number,
): IndexRange {
  if (itemCount <= 0) {
    return { startIndex: 0, endIndex: 0 };
  }

  if (itemHeight <= 0 || viewportHeight <= 0) {
    return { startIndex: 0, endIndex: itemCount };
  }

  const overscan = Math.max(0, overscanItems);
  const startIndex = Math.max(0, Math.floor(scrollTop / itemHeight) - overscan);
  const endIndex = Math.min(
    itemCount,
    Math.ceil((scrollTop + viewportHeight) / itemHeight) + overscan,
  );

  return {
    startIndex: Math.min(startIndex, endIndex),
    endIndex,
  };
}

/** prefix[i] is the y-offset of item i; prefix[0] === 0. */
export function buildHeightPrefixSums(heights: readonly number[]): number[] {
  const prefix = [0];
  for (let index = 0; index < heights.length; index += 1) {
    prefix.push(prefix[index]! + heights[index]!);
  }
  return prefix;
}

function firstVisibleIndex(prefixSums: readonly number[], scrollTop: number, itemCount: number): number {
  let lo = 0;
  let hi = itemCount;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (prefixSums[mid + 1]! <= scrollTop) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function lowerBoundOffset(prefixSums: readonly number[], offset: number): number {
  let lo = 0;
  let hi = prefixSums.length - 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (prefixSums[mid]! < offset) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Visible index span for vertically virtualized lists with per-item heights. */
export function visibleIndexRangeVariable(
  scrollTop: number,
  viewportHeight: number,
  prefixSums: readonly number[],
  overscanItems: number,
): IndexRange {
  const itemCount = prefixSums.length - 1;
  if (itemCount <= 0) {
    return { startIndex: 0, endIndex: 0 };
  }

  if (viewportHeight <= 0) {
    return { startIndex: 0, endIndex: itemCount };
  }

  const totalHeight = prefixSums[itemCount]!;
  if (totalHeight <= 0) {
    return { startIndex: 0, endIndex: itemCount };
  }

  const overscan = Math.max(0, overscanItems);
  const scrollStart = Math.max(0, scrollTop);
  const scrollEnd = scrollTop + viewportHeight;

  const startIndex = Math.max(0, firstVisibleIndex(prefixSums, scrollStart, itemCount) - overscan);
  const endIndex = Math.min(
    itemCount,
    lowerBoundOffset(prefixSums, scrollEnd) + overscan,
  );

  return {
    startIndex: Math.min(startIndex, endIndex),
    endIndex,
  };
}

export function indexRangeSpacerHeightsVariable(
  range: IndexRange,
  prefixSums: readonly number[],
): { topHeight: number; bottomHeight: number } {
  const itemCount = prefixSums.length - 1;
  if (itemCount <= 0) {
    return { topHeight: 0, bottomHeight: 0 };
  }

  const totalHeight = prefixSums[itemCount]!;
  const topHeight = prefixSums[range.startIndex] ?? 0;
  const visibleBottom = prefixSums[range.endIndex] ?? totalHeight;
  const bottomHeight = Math.max(0, totalHeight - visibleBottom);
  return { topHeight, bottomHeight };
}

export function indexRangeSpacerHeights(
  range: IndexRange,
  itemHeight: number,
  itemCount: number,
): { topHeight: number; bottomHeight: number } {
  if (itemCount <= 0 || itemHeight <= 0) {
    return { topHeight: 0, bottomHeight: 0 };
  }

  const totalHeight = itemCount * itemHeight;
  const topHeight = range.startIndex * itemHeight;
  const visibleHeight = (range.endIndex - range.startIndex) * itemHeight;
  const bottomHeight = Math.max(0, totalHeight - topHeight - visibleHeight);
  return { topHeight, bottomHeight };
}

export function clipIntersectsBeatRange(
  clip: { startBeat: number; durationBeats: number },
  range: BeatRange,
): boolean {
  return noteIntersectsBeatRange(
    clip.startBeat,
    clip.durationBeats,
    range.startBeat,
    range.endBeat,
  );
}

export function noteIntersectsBeatRange(
  noteStartBeat: number,
  noteDurationBeats: number,
  visibleStartBeat: number,
  visibleEndBeat: number,
): boolean {
  const noteEndBeat = noteStartBeat + noteDurationBeats;
  return noteEndBeat > visibleStartBeat && noteStartBeat < visibleEndBeat;
}

export function filterClipsInViewport<T extends { id: string; startBeat: number; durationBeats: number }>(
  clips: readonly T[],
  beatRange: BeatRange,
  alwaysKeepIds: ReadonlySet<string>,
): T[] {
  return clips.filter(
    (clip) =>
      alwaysKeepIds.has(clip.id) || clipIntersectsBeatRange(clip, beatRange),
  );
}

export function filterNotesInVisibleBeatRange<T extends { id: string; startBeat: number; durationBeats: number }>(
  notes: readonly T[],
  clipStartBeat: number,
  visibleStartBeat: number,
  visibleEndBeat: number,
  alwaysVisibleNoteIds: ReadonlySet<string>,
): T[] {
  return notes.filter((note) => {
    if (alwaysVisibleNoteIds.has(note.id)) return true;
    const relStartBeat = note.startBeat - clipStartBeat;
    return noteIntersectsBeatRange(
      relStartBeat,
      note.durationBeats,
      visibleStartBeat,
      visibleEndBeat,
    );
  });
}

/** Pitch span for a visible row index range (caller supplies rowIndexToPitch to avoid circular imports). */
export function visiblePitchBandFromRowRange(
  startIndex: number,
  endIndex: number,
  rowIndexToPitch: (rowIndex: number) => number,
): { minPitch: number; maxPitch: number } | null {
  if (endIndex <= startIndex) return null;
  return {
    minPitch: rowIndexToPitch(endIndex - 1),
    maxPitch: rowIndexToPitch(startIndex),
  };
}

export function filterNotesInVisiblePitchRange<T extends { id: string; pitch: number }>(
  notes: readonly T[],
  minPitch: number,
  maxPitch: number,
  alwaysVisibleNoteIds: ReadonlySet<string>,
): T[] {
  return notes.filter(
    (note) =>
      alwaysVisibleNoteIds.has(note.id) ||
      (note.pitch >= minPitch && note.pitch <= maxPitch),
  );
}

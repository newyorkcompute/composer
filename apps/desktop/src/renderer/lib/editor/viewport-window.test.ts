import { describe, expect, it } from "vitest";
import {
  barRangeLength,
  buildHeightPrefixSums,
  clipIntersectsBeatRange,
  DEFAULT_OVERSCAN_BARS,
  filterClipsInViewport,
  filterNotesInVisibleBeatRange,
  filterNotesInVisiblePitchRange,
  indexRangeSpacerHeights,
  indexRangeSpacerHeightsVariable,
  noteIntersectsBeatRange,
  visibleBarRange,
  visibleBeatRange,
  visibleIndexRange,
  visibleIndexRangeVariable,
  visiblePitchBandFromRowRange,
} from "./viewport-window";

describe("visibleBeatRange", () => {
  it("maps scroll viewport to beat span with overscan", () => {
    expect(visibleBeatRange(96, 192, 24, 4, 64)).toEqual({
      startBeat: 0,
      endBeat: 16,
    });
  });

  it("clamps to content bounds", () => {
    expect(visibleBeatRange(480, 96, 24, 0, 32)).toEqual({
      startBeat: 20,
      endBeat: 24,
    });
  });

  it("allows unbounded end beat when maxBeat is omitted", () => {
    expect(visibleBeatRange(480, 96, 24, 2)).toEqual({
      startBeat: 18,
      endBeat: 26,
    });
  });
});

describe("visibleBarRange", () => {
  it("returns bar indices for the visible viewport", () => {
    expect(
      visibleBarRange(192, 192, 24, 4, 16, DEFAULT_OVERSCAN_BARS),
    ).toEqual({ startBar: 0, endBar: 6 });
  });

  it("clamps to project length", () => {
    expect(visibleBarRange(0, 96, 24, 4, 4, 2)).toEqual({
      startBar: 0,
      endBar: 3,
    });
  });

  it("handles empty projects", () => {
    expect(visibleBarRange(0, 96, 24, 4, 0, 2)).toEqual({
      startBar: 0,
      endBar: 0,
    });
    expect(barRangeLength({ startBar: 0, endBar: 0 })).toBe(0);
  });
});

describe("visibleIndexRange", () => {
  it("returns visible row indices with overscan", () => {
    expect(visibleIndexRange(112, 168, 56, 10, 1)).toEqual({
      startIndex: 1,
      endIndex: 6,
    });
  });

  it("returns empty range when itemCount is 0", () => {
    expect(visibleIndexRange(0, 400, 40, 0, 2)).toEqual({
      startIndex: 0,
      endIndex: 0,
    });
  });

  it("returns the full range when itemHeight or viewportHeight is 0", () => {
    expect(visibleIndexRange(100, 400, 0, 10, 2)).toEqual({
      startIndex: 0,
      endIndex: 10,
    });
    expect(visibleIndexRange(100, 0, 40, 10, 2)).toEqual({
      startIndex: 0,
      endIndex: 10,
    });
  });

  it("clamps past the end of the list", () => {
    expect(visibleIndexRange(1000, 200, 40, 8, 4)).toEqual({
      startIndex: 8,
      endIndex: 8,
    });
  });
});

describe("variable-height viewport", () => {
  const heights = [56, 120, 56] as const;
  const prefix = buildHeightPrefixSums(heights);

  it("builds height prefix sums", () => {
    expect(prefix).toEqual([0, 56, 176, 232]);
  });

  it("maps scroll position to visible indices", () => {
    expect(
      visibleIndexRangeVariable(60, 100, prefix, 0),
    ).toEqual({ startIndex: 1, endIndex: 2 });
    expect(
      visibleIndexRangeVariable(0, 56, prefix, 0),
    ).toEqual({ startIndex: 0, endIndex: 1 });
  });

  it("computes spacers for variable ranges", () => {
    expect(
      indexRangeSpacerHeightsVariable({ startIndex: 1, endIndex: 2 }, prefix),
    ).toEqual({ topHeight: 56, bottomHeight: 56 });
  });
});

describe("indexRangeSpacerHeights", () => {
  it("computes top and bottom spacer heights", () => {
    expect(
      indexRangeSpacerHeights({ startIndex: 2, endIndex: 5 }, 56, 10),
    ).toEqual({ topHeight: 112, bottomHeight: 280 });
  });

  it("returns zero spacers for empty lists", () => {
    expect(indexRangeSpacerHeights({ startIndex: 0, endIndex: 0 }, 40, 0)).toEqual({
      topHeight: 0,
      bottomHeight: 0,
    });
  });
});

describe("clipIntersectsBeatRange", () => {
  const clip = { startBeat: 8, durationBeats: 4 };

  it("detects overlap inside the range", () => {
    expect(clipIntersectsBeatRange(clip, { startBeat: 0, endBeat: 16 })).toBe(true);
  });

  it("returns false when the clip starts at the exclusive end", () => {
    expect(clipIntersectsBeatRange(clip, { startBeat: 0, endBeat: 8 })).toBe(false);
  });
});

describe("noteIntersectsBeatRange", () => {
  it("detects horizontal overlap", () => {
    expect(noteIntersectsBeatRange(4, 2, 0, 8)).toBe(true);
    expect(noteIntersectsBeatRange(8, 2, 0, 8)).toBe(false);
    expect(noteIntersectsBeatRange(1, 1, 2, 4)).toBe(false);
  });
});

describe("filterNotesInVisibleBeatRange", () => {
  const notes = [
    { id: "a", startBeat: 0, durationBeats: 1 },
    { id: "b", startBeat: 8, durationBeats: 1 },
    { id: "c", startBeat: 16, durationBeats: 1 },
  ] as const;

  it("keeps notes intersecting the visible beat window", () => {
    expect(
      filterNotesInVisibleBeatRange(notes, 0, 0, 10, new Set()),
    ).toEqual([notes[0], notes[1]]);
  });

  it("always keeps pinned note ids", () => {
    expect(
      filterNotesInVisibleBeatRange(notes, 0, 0, 2, new Set(["c"])),
    ).toEqual([notes[0], notes[2]]);
  });
});

describe("filterNotesInVisiblePitchRange", () => {
  const notes = [
    { id: "a", pitch: 48 },
    { id: "b", pitch: 60 },
    { id: "c", pitch: 72 },
  ] as const;

  it("keeps notes inside the visible pitch band", () => {
    expect(
      filterNotesInVisiblePitchRange(notes, 55, 65, new Set()),
    ).toEqual([notes[1]]);
  });

  it("always keeps pinned note ids", () => {
    expect(
      filterNotesInVisiblePitchRange(notes, 55, 65, new Set(["a", "c"])),
    ).toEqual([notes[0], notes[1], notes[2]]);
  });
});

describe("visiblePitchBandFromRowRange", () => {
  const rowIndexToPitch = (row: number) => 127 - row;

  it("maps row indices to min/max pitch", () => {
    expect(visiblePitchBandFromRowRange(2, 5, rowIndexToPitch)).toEqual({
      minPitch: 123,
      maxPitch: 125,
    });
  });

  it("returns null for empty row ranges", () => {
    expect(visiblePitchBandFromRowRange(3, 3, rowIndexToPitch)).toBeNull();
  });
});

describe("filterClipsInViewport", () => {
  const clips = [
    { id: "a", startBeat: 0, durationBeats: 4 },
    { id: "b", startBeat: 16, durationBeats: 4 },
  ] as const;

  it("keeps clips intersecting the beat range", () => {
    expect(
      filterClipsInViewport(clips, { startBeat: 0, endBeat: 8 }, new Set()),
    ).toEqual([clips[0]]);
  });

  it("always keeps pinned clip ids", () => {
    expect(
      filterClipsInViewport(
        clips,
        { startBeat: 0, endBeat: 1 },
        new Set(["b"]),
      ),
    ).toEqual([clips[0], clips[1]]);
  });
});

import { describe, expect, it } from "vitest";
import type { TakeFolder } from "./take-folders";
import {
  applyCompSwipe,
  createCompRegionId,
  createTakeFolderId,
  expandTakeFolderAudibleSegments,
  isClipAudibleInTakeFolders,
  planRecordingTakeFolder,
  removeClipFromTakeFolders,
} from "./take-folders";

function makeFolder(overrides: Partial<TakeFolder> = {}): TakeFolder {
  return {
    id: createTakeFolderId(),
    startBeat: 0,
    durationBeats: 16,
    takeClipIds: ["clip-a", "clip-b"],
    activeTakeClipId: "clip-a",
    expanded: false,
    compRegions: [],
    ...overrides,
  };
}

describe("planRecordingTakeFolder", () => {
  it("returns null when no overlap with existing clips", () => {
    const result = planRecordingTakeFolder({
      folders: [],
      clips: [{ id: "clip-a", startBeat: 0, durationBeats: 4 }],
      newClipId: "clip-new",
      startBeat: 8,
      durationBeats: 4,
    });
    expect(result).toBeNull();
  });

  it("creates a folder when a new recording overlaps an existing clip", () => {
    const result = planRecordingTakeFolder({
      folders: [],
      clips: [{ id: "clip-a", startBeat: 0, durationBeats: 8 }],
      newClipId: "clip-new",
      startBeat: 4,
      durationBeats: 8,
    });
    expect(result).not.toBeNull();
    expect(result!.takeClipIds).toEqual(["clip-a", "clip-new"]);
    expect(result!.activeTakeClipId).toBe("clip-new");
    expect(result!.expanded).toBe(true);
  });

  it("extends an existing overlapping folder", () => {
    const existing = makeFolder({
      startBeat: 0,
      durationBeats: 8,
      takeClipIds: ["clip-a", "clip-b"],
      activeTakeClipId: "clip-b",
    });
    const result = planRecordingTakeFolder({
      folders: [existing],
      clips: [],
      newClipId: "clip-c",
      startBeat: 6,
      durationBeats: 6,
    });
    expect(result!.takeClipIds).toContain("clip-c");
    expect(result!.durationBeats).toBeGreaterThanOrEqual(12);
  });
});

describe("expandTakeFolderAudibleSegments", () => {
  it("returns a single segment for active take when no comp regions", () => {
    const folder = makeFolder({ startBeat: 0, durationBeats: 8 });
    const segments = expandTakeFolderAudibleSegments(folder);
    expect(segments).toEqual([
      { takeClipId: "clip-a", startBeat: 0, durationBeats: 8 },
    ]);
  });

  it("applies comp regions over the folder span", () => {
    const folder = makeFolder({
      startBeat: 0,
      durationBeats: 8,
      activeTakeClipId: "clip-a",
      compRegions: [
        {
          id: createCompRegionId(),
          startBeat: 2,
          durationBeats: 4,
          takeClipId: "clip-b",
        },
      ],
    });
    const segments = expandTakeFolderAudibleSegments(folder);
    expect(segments.some((s) => s.takeClipId === "clip-b" && s.startBeat === 2)).toBe(
      true,
    );
  });
});

describe("applyCompSwipe", () => {
  it("adds a comp region for the swiped range", () => {
    const folder = makeFolder({ startBeat: 0, durationBeats: 16 });
    const next = applyCompSwipe(folder, {
      startBeat: 4,
      durationBeats: 4,
      takeClipId: "clip-b",
    });
    expect(next.compRegions).toHaveLength(1);
    expect(next.compRegions[0]!.takeClipId).toBe("clip-b");
    expect(next.activeTakeClipId).toBe("clip-b");
  });

  it("ignores invalid take clip ids", () => {
    const folder = makeFolder();
    const next = applyCompSwipe(folder, {
      startBeat: 0,
      durationBeats: 4,
      takeClipId: "clip-missing",
    });
    expect(next).toBe(folder);
  });
});

describe("removeClipFromTakeFolders", () => {
  it("dissolves folder when fewer than two takes remain", () => {
    const folder = makeFolder({ takeClipIds: ["clip-a", "clip-b"] });
    const next = removeClipFromTakeFolders([folder], "clip-a");
    expect(next).toHaveLength(0);
  });

  it("updates active take when active clip is removed", () => {
    const folder = makeFolder({
      takeClipIds: ["clip-a", "clip-b", "clip-c"],
      activeTakeClipId: "clip-a",
    });
    const next = removeClipFromTakeFolders([folder], "clip-a");
    expect(next).toHaveLength(1);
    expect(next[0]!.takeClipIds).toEqual(["clip-b", "clip-c"]);
    expect(next[0]!.activeTakeClipId).toBe("clip-c");
  });
});

describe("isClipAudibleInTakeFolders", () => {
  it("returns true for clips not in any folder", () => {
    expect(isClipAudibleInTakeFolders("orphan", [])).toBe(true);
  });

  it("returns true only for active take when no comp regions", () => {
    const folder = makeFolder({ activeTakeClipId: "clip-a" });
    expect(isClipAudibleInTakeFolders("clip-a", [folder])).toBe(true);
    expect(isClipAudibleInTakeFolders("clip-b", [folder])).toBe(false);
  });
});
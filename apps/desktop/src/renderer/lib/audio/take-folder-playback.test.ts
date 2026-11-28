import { describe, expect, it } from "vitest";
import {
  createCompRegionId,
  createTakeFolderId,
  type TakeFolder,
} from "@composer/desktop/shared/take-folders";
import { audiblePlaybackWindowsForSpan, filterClipsForTakeFolders } from "./take-folder-playback";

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

describe("filterClipsForTakeFolders", () => {
  it("keeps only the active take when no comp regions", () => {
    const track = {
      takeFolders: [makeFolder({ activeTakeClipId: "clip-a" })],
    };
    const clips = [{ id: "clip-a" }, { id: "clip-b" }];
    expect(filterClipsForTakeFolders(track, clips).map((c) => c.id)).toEqual([
      "clip-a",
    ]);
  });
});

describe("audiblePlaybackWindowsForSpan", () => {
  it("returns full span for clips outside folders", () => {
    expect(
      audiblePlaybackWindowsForSpan("clip-x", 4, 8, []),
    ).toEqual([{ startBeat: 4, durationBeats: 8 }]);
  });

  it("returns comp-limited windows for inactive takes", () => {
    const folder = makeFolder({
      startBeat: 0,
      durationBeats: 12,
      activeTakeClipId: "clip-a",
      compRegions: [
        {
          id: createCompRegionId(),
          startBeat: 4,
          durationBeats: 4,
          takeClipId: "clip-b",
        },
      ],
    });
    const windows = audiblePlaybackWindowsForSpan("clip-b", 0, 12, [folder]);
    expect(windows).toEqual([{ startBeat: 4, durationBeats: 4 }]);
  });
});
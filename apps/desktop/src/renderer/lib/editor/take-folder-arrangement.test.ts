import { describe, expect, it } from "vitest";
import type { TakeFolder } from "@composer/desktop/shared/take-folders";
import {
  clipsVisibleInArrangement,
  laneClipHeight,
  projectHasExpandedTakeFolder,
  resolveTrackArrangementRowHeight,
  takeLaneHeight,
  takeLaneTopOffset,
  trackHasExpandedTakeFolder,
} from "./take-folder-arrangement";

function makeFolder(overrides: Partial<TakeFolder> = {}): TakeFolder {
  return {
    id: "tf-1",
    startBeat: 0,
    durationBeats: 8,
    takeClipIds: ["clip-a", "clip-b", "clip-c"],
    activeTakeClipId: "clip-a",
    expanded: false,
    compRegions: [],
    ...overrides,
  };
}

describe("take-folder-arrangement", () => {
  const baseHeight = 56;

  it("resolves row height from shared take-folder helper", () => {
    expect(
      resolveTrackArrangementRowHeight({ takeFolders: [] }, baseHeight),
    ).toBe(baseHeight);
    expect(
      resolveTrackArrangementRowHeight(
        { takeFolders: [makeFolder({ expanded: true })] },
        baseHeight,
      ),
    ).toBe(baseHeight + 3 * takeLaneHeight(baseHeight));
  });

  it("computes lane metrics", () => {
    expect(takeLaneHeight(baseHeight)).toBe(40);
    expect(takeLaneTopOffset(baseHeight, 1)).toBe(40);
    expect(laneClipHeight(baseHeight)).toBe(36);
  });

  it("filters clips for collapsed and expanded folders", () => {
    const folder = makeFolder({ expanded: false, activeTakeClipId: "clip-b" });
    const track = {
      clips: [
        { id: "solo" },
        { id: "clip-a" },
        { id: "clip-b" },
        { id: "clip-c" },
      ],
      takeFolders: [folder],
    };
    expect(clipsVisibleInArrangement(track).map((c) => c.id)).toEqual([
      "solo",
      "clip-b",
    ]);

    const expanded = { ...track, takeFolders: [{ ...folder, expanded: true }] };
    expect(clipsVisibleInArrangement(expanded).map((c) => c.id)).toEqual([
      "solo",
      "clip-a",
      "clip-b",
      "clip-c",
    ]);
  });

  it("detects expanded folders in a project", () => {
    expect(projectHasExpandedTakeFolder([{ takeFolders: [makeFolder()] }])).toBe(
      false,
    );
    expect(
      projectHasExpandedTakeFolder([
        { takeFolders: [makeFolder({ expanded: true })] },
      ]),
    ).toBe(true);
    expect(
      trackHasExpandedTakeFolder([makeFolder({ expanded: true })]),
    ).toBe(true);
  });
});
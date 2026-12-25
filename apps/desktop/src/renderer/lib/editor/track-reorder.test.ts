import { describe, expect, it } from "vitest";
import { DEMO_PROJECT } from "@composer/song";
import {
  projectWithTrackReorderPreview,
  resolveTrackReorderSlot,
} from "./track-reorder";

describe("resolveTrackReorderSlot", () => {
  it.each([
    ["the lower half of its own row", 0, 40, 0],
    ["the upper half of the row below", 0, 60, 0],
    ["the lower half of the row below", 0, 100, 1],
    ["the upper half of the row above", 2, 60, 1],
    ["below every row", 0, 999, 4],
    ["above every row", 2, -20, 0],
  ])("in %s", (_, ownRow, y, slot) => {
    expect(resolveTrackReorderSlot(y, 0, 0, 56, 5, ownRow)).toBe(slot);
  });

  it("accounts for scroll offset and viewport top", () => {
    // clientY 110, viewport top 100, scrollTop 80 is 90 px down: in the upper half of row 2.
    expect(resolveTrackReorderSlot(110, 100, 80, 40, 5, 4)).toBe(2);
  });
});

describe("projectWithTrackReorderPreview", () => {
  it("returns the original project when preview is inactive", () => {
    expect(projectWithTrackReorderPreview(DEMO_PROJECT, null)).toBe(DEMO_PROJECT);
  });

  it("previews a reorder without mutating the source project", () => {
    const preview = projectWithTrackReorderPreview(DEMO_PROJECT, {
      trackId: "trk-drums",
      toIndex: 2,
    });
    expect(preview.tracks.map((track) => track.id)[2]).toBe("trk-drums");
    expect(DEMO_PROJECT.tracks[0]!.id).toBe("trk-drums");
  });
});

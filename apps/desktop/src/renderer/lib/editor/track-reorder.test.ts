import { describe, expect, it } from "vitest";
import { DEMO_PROJECT } from "@/lib/project";
import {
  projectWithTrackReorderPreview,
  reorderProjectTracks,
  resolveTrackReorderTargetIndex,
  trackIndexInOrder,
} from "./track-reorder";

describe("reorderProjectTracks", () => {
  it("moves a track and keeps its clips attached", () => {
    const drums = DEMO_PROJECT.tracks[0]!;
    const next = reorderProjectTracks(DEMO_PROJECT, 0, 2);
    expect(next).not.toBeNull();
    expect(next!.tracks.map((track) => track.id)).toEqual([
      DEMO_PROJECT.tracks[1]!.id,
      DEMO_PROJECT.tracks[2]!.id,
      drums.id,
      ...DEMO_PROJECT.tracks.slice(3).map((track) => track.id),
    ]);
    expect(next!.tracks[2]!.clips).toEqual(drums.clips);
  });

  it("returns null for no-op or invalid indices", () => {
    expect(reorderProjectTracks(DEMO_PROJECT, 1, 1)).toBeNull();
    expect(reorderProjectTracks(DEMO_PROJECT, -1, 1)).toBeNull();
    expect(reorderProjectTracks(DEMO_PROJECT, 0, 99)).toBeNull();
  });
});

describe("resolveTrackReorderTargetIndex", () => {
  it("resolves drop index from lane pointer position", () => {
    const rowHeight = 56;
    expect(resolveTrackReorderTargetIndex(10, 0, 0, rowHeight, 5)).toBe(0);
    expect(resolveTrackReorderTargetIndex(rowHeight + 10, 0, 0, rowHeight, 5)).toBe(1);
    expect(resolveTrackReorderTargetIndex(rowHeight * 4 + 40, 0, 0, rowHeight, 5)).toBe(4);
  });

  it("accounts for scroll offset and viewport top", () => {
    const rowHeight = 40;
    // clientY 110, viewport top 100, scrollTop 80 → content y=90 → before midpoint 100 → index 2
    expect(resolveTrackReorderTargetIndex(110, 100, 80, rowHeight, 5)).toBe(2);
  });
});

describe("projectWithTrackReorderPreview", () => {
  it("returns the original project when preview is inactive", () => {
    expect(projectWithTrackReorderPreview(DEMO_PROJECT, null, null)).toBe(DEMO_PROJECT);
    expect(projectWithTrackReorderPreview(DEMO_PROJECT, "trk-drums", null)).toBe(
      DEMO_PROJECT,
    );
  });

  it("previews a reorder without mutating the source project", () => {
    const preview = projectWithTrackReorderPreview(DEMO_PROJECT, "trk-drums", 2);
    expect(preview.tracks.map((track) => track.id)[2]).toBe("trk-drums");
    expect(DEMO_PROJECT.tracks[0]!.id).toBe("trk-drums");
  });
});

describe("trackIndexInOrder", () => {
  it("finds the track index", () => {
    expect(trackIndexInOrder(DEMO_PROJECT.tracks, "trk-chords")).toBe(1);
    expect(trackIndexInOrder(DEMO_PROJECT.tracks, "missing")).toBe(-1);
  });
});

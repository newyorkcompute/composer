import { describe, expect, it } from "vitest";
import { DEMO_PROJECT } from "./index";
import { reorderProjectTracks, trackIndexInOrder } from "./track-order";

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

describe("trackIndexInOrder", () => {
  it("finds the track index", () => {
    expect(trackIndexInOrder(DEMO_PROJECT.tracks, "trk-chords")).toBe(1);
    expect(trackIndexInOrder(DEMO_PROJECT.tracks, "missing")).toBe(-1);
  });
});

import { describe, expect, it } from "vitest";

import { DEMO_PROJECT, type MidiTrack, type Project } from "@composer/song";
import { buildContextTrackSummaries } from "@/lib/agent/context-tracks";
import { MAX_CONTEXT_TRACKS } from "@composer/desktop/shared/agent-bounds";

function projectWithTracks(tracks: Project["tracks"], selectedTrackIds: string[]): Project {
  return {
    ...DEMO_PROJECT,
    tracks,
    selection: {
      ...DEMO_PROJECT.selection,
      trackIds: selectedTrackIds,
      clipIds: [],
      barRange: { startBar: 0, endBar: 4 },
    },
  };
}

describe("buildContextTrackSummaries", () => {
  it("keeps a late selected track ahead of non-selected tracks under the cap", () => {
    const template = DEMO_PROJECT.tracks[0] as MidiTrack;
    const tracks = Array.from({ length: 256 }, (_, index) => ({
      ...template,
      id: `trk-${index}`,
      name: `Track ${index}`,
      clips: [],
    }));
    const lateSelectedId = "trk-200";
    const project = projectWithTracks(tracks, [lateSelectedId]);

    const { tracks: summaries, tracksTruncated } = buildContextTrackSummaries(
      project,
      { startBar: 0, endBar: 4 },
    );

    expect(tracksTruncated).toBe(true);
    expect(summaries.length).toBe(MAX_CONTEXT_TRACKS);
    expect(summaries.some((track) => track.id === lateSelectedId)).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import { createMidiTrackFixture } from "@/components/editor/track-list/track-insert-test-fixtures";
import type { Project } from "@/lib/project";
import { resolveDeviceRackTrack } from "./resolve-device-rack-track";

function projectFixture(
  overrides: Pick<Project, "tracks" | "selection">,
): Project {
  return {
    id: "proj",
    name: "Test",
    tempo: 120,
    key: "C",
    scale: "major",
    lengthBars: 8,
    timeSignature: { beatsPerBar: 4, beatUnit: 4 },
    ...overrides,
  } as Project;
}

describe("resolveDeviceRackTrack", () => {
  it("returns null with no selection", () => {
    expect(
      resolveDeviceRackTrack(
        projectFixture({
          tracks: [createMidiTrackFixture({ id: "trk-a", name: "A" })],
          selection: { trackIds: [], clipIds: [], noteIds: [], barRange: null },
        }),
      ),
    ).toBeNull();
  });

  it("prefers the selected clip's track", () => {
    const drums = createMidiTrackFixture({ id: "trk-drums", name: "Drums" });
    drums.clips = [
      {
        id: "clip-1",
        trackId: "trk-drums",
        name: "Beat",
        startBeat: 0,
        durationBeats: 16,
        notes: [],
        locked: false,
      },
    ];
    const bass = createMidiTrackFixture({ id: "trk-bass", name: "Bass" });

    const resolved = resolveDeviceRackTrack(
      projectFixture({
        tracks: [drums, bass],
        selection: {
          trackIds: ["trk-bass"],
          clipIds: ["clip-1"],
          noteIds: [],
          barRange: null,
        },
      }),
    );

    expect(resolved?.id).toBe("trk-drums");
  });

  it("falls back to the most recently selected track", () => {
    const lead = createMidiTrackFixture({ id: "trk-lead", name: "Lead" });
    const pad = createMidiTrackFixture({ id: "trk-pad", name: "Pad" });

    const resolved = resolveDeviceRackTrack(
      projectFixture({
        tracks: [lead, pad],
        selection: {
          trackIds: ["trk-lead", "trk-pad"],
          clipIds: [],
          noteIds: [],
          barRange: null,
        },
      }),
    );

    expect(resolved?.id).toBe("trk-pad");
  });
});

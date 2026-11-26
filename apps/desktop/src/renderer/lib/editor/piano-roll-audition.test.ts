import { describe, expect, it } from "vitest";
import { DEMO_PROJECT, type MidiTrack, type Project } from "@/lib/project";
import { resolvePianoRollAuditionTrackId } from "./piano-roll-audition";

function midiTrack(id: string, name: string): MidiTrack {
  const template = DEMO_PROJECT.tracks.find((track) => track.kind === "midi") as MidiTrack;
  return { ...template, id, name, clips: [] };
}

function projectWithTracks(
  tracks: Project["tracks"],
  selection: Partial<Project["selection"]> = {},
): Project {
  return {
    ...DEMO_PROJECT,
    tracks,
    selection: {
      ...DEMO_PROJECT.selection,
      ...selection,
    },
  };
}

describe("resolvePianoRollAuditionTrackId", () => {
  it("prefers the selected MIDI clip track", () => {
    const project = projectWithTracks(
      [midiTrack("trk-a", "A"), midiTrack("trk-b", "B")],
      { trackIds: ["trk-a"], clipIds: ["clip-on-b"] },
    );

    expect(resolvePianoRollAuditionTrackId(project, "trk-b")).toBe("trk-b");
  });

  it("falls back to the first selected MIDI track when no clip track is provided", () => {
    const audioTemplate = DEMO_PROJECT.tracks.find((track) => track.kind === "audio")!;
    const project = projectWithTracks(
      [
        { ...audioTemplate, id: "trk-audio", name: "Audio", clips: [] },
        midiTrack("trk-midi", "Midi"),
      ],
      { trackIds: ["trk-audio", "trk-midi"] },
    );

    expect(resolvePianoRollAuditionTrackId(project, null)).toBe("trk-midi");
  });

  it("falls back to the first MIDI track when nothing is selected", () => {
    const audioTemplate = DEMO_PROJECT.tracks.find((track) => track.kind === "audio")!;
    const project = projectWithTracks([
      { ...audioTemplate, id: "trk-audio", name: "Audio", clips: [] },
      midiTrack("trk-first-midi", "Midi"),
    ]);

    expect(resolvePianoRollAuditionTrackId(project, null)).toBe("trk-first-midi");
  });
});
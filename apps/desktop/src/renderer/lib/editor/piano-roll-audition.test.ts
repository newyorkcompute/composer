import { describe, expect, it, vi } from "vitest";
import {
  DEMO_PROJECT,
  type MidiNote,
  type MidiTrack,
  type Project,
} from "@composer/song";
import {
  resolvePianoRollAuditionTrackId,
  syncNoteDragPitchAudition,
} from "./piano-roll-audition";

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

describe("syncNoteDragPitchAudition", () => {
  const notesAt = (pitch: number): MidiNote[] => [
    {
      id: "note-b3",
      pitch,
      startBeat: 0,
      durationBeats: 1,
      velocity: 98,
    },
  ];

  it("re-auditions only when move-drag pitch changes", () => {
    const auditionNoteOn = vi.fn();
    const auditionNoteOff = vi.fn();

    const same = syncNoteDragPitchAudition({
      mode: "move",
      grabbedNoteId: "note-b3",
      previewNotes: notesAt(59),
      auditionedPitch: 59,
      auditionNoteOn,
      auditionNoteOff,
    });
    expect(same).toBe(59);
    expect(auditionNoteOn).not.toHaveBeenCalled();
    expect(auditionNoteOff).not.toHaveBeenCalled();

    const next = syncNoteDragPitchAudition({
      mode: "move",
      grabbedNoteId: "note-b3",
      previewNotes: notesAt(61),
      auditionedPitch: 59,
      auditionNoteOn,
      auditionNoteOff,
    });
    expect(next).toBe(61);
    expect(auditionNoteOff).toHaveBeenCalledWith(59);
    expect(auditionNoteOn).toHaveBeenCalledWith(61, 98);
  });

  it("does not audition on resize modes", () => {
    const auditionNoteOn = vi.fn();
    const auditionNoteOff = vi.fn();
    const result = syncNoteDragPitchAudition({
      mode: "resize-end",
      grabbedNoteId: "note-b3",
      previewNotes: notesAt(70),
      auditionedPitch: 59,
      auditionNoteOn,
      auditionNoteOff,
    });
    expect(result).toBe(59);
    expect(auditionNoteOn).not.toHaveBeenCalled();
    expect(auditionNoteOff).not.toHaveBeenCalled();
  });
});
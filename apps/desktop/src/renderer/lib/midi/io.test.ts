import { describe, expect, it } from "vitest";
import { Midi } from "@tonejs/midi";
import { DEMO_PROJECT } from "@/lib/project";
import { createInitialStore, projectReducer, resolveProject } from "@/lib/project/store";
import { exportProjectMidi, importMidiToClip, MidiImportError } from "./io";

describe("midi io", () => {
  it("rejects empty or header-only MIDI files", () => {
    const empty = new Midi();
    const buffer = empty.toArray().buffer as ArrayBuffer;

    expect(() =>
      importMidiToClip(buffer, "trk-drums", DEMO_PROJECT, 0),
    ).toThrow(MidiImportError);
    expect(() =>
      importMidiToClip(buffer, "trk-drums", DEMO_PROJECT, 0),
    ).toThrow(/no tracks/i);
  });

  it("exports committed project state only, not active preview", () => {
    let store = createInitialStore();
    const previewPatch = {
      type: "addMidiClip" as const,
      trackId: "trk-drums",
      clip: {
        id: "clip-preview-only",
        trackId: "trk-drums",
        name: "Preview Drums",
        startBeat: 0,
        durationBeats: 4,
        locked: false,
        notes: [{ id: "n-prev", pitch: 99, startBeat: 0, durationBeats: 1, velocity: 100 }],
      },
    };
    store = projectReducer(store, {
      type: "START_PREVIEW",
      transaction: {
        takes: [{ id: "t1", name: "Take", patches: [previewPatch] }],
        activeTakeId: "t1",
      },
    });

    const resolved = resolveProject(store);
    const committedExport = exportProjectMidi(store.committed);
    const resolvedExport = exportProjectMidi(resolved);

    const committedMidi = new Midi(committedExport);
    const resolvedMidi = new Midi(resolvedExport);

    const committedNotes = committedMidi.tracks.flatMap((t) => t.notes);
    const resolvedNotes = resolvedMidi.tracks.flatMap((t) => t.notes);

    expect(resolvedNotes.some((n) => n.midi === 99)).toBe(true);
    expect(committedNotes.some((n) => n.midi === 99)).toBe(false);
  });
});

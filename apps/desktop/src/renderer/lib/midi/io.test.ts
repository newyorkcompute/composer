import { describe, expect, it } from "vitest";
import { createDefaultTrackInserts } from "@composer/desktop/shared/track-inserts";
import { createDefaultTrackAutomation } from "@composer/desktop/shared/track-automation";
import { createDefaultTrackSends } from "@composer/desktop/shared/track-sends";

import { Midi } from "@tonejs/midi";
import { DEMO_PROJECT, type MidiTrack, type Project } from "@/lib/project";
import { createInitialStore, projectReducer, resolveProject } from "@/lib/project/store";
import {
  exportProjectMidi,
  importMidiToClip,
  MidiImportError,
  projectHasExportableMidi,
} from "./io";

describe("midi io", () => {
  it("projectHasExportableMidi returns true when MIDI notes exist", () => {
    expect(projectHasExportableMidi(DEMO_PROJECT)).toBe(true);
  });

  it("projectHasExportableMidi returns false for audio-only projects", () => {
    const project: Project = {
      ...DEMO_PROJECT,
      tracks: [
        {
          id: "trk-vox",
          name: "Vocals",
          kind: "audio",
          mute: false,
          solo: false,
          volume: 0.75,
          pan: 0,
          locked: false,
          inserts: createDefaultTrackInserts(),
          automation: createDefaultTrackAutomation(),
          sends: createDefaultTrackSends(),
          clips: [],
        },
      ],
    };

    expect(projectHasExportableMidi(project)).toBe(false);
  });

  it("projectHasExportableMidi returns false for empty MIDI tracks and noteless clips", () => {
    const firstTrack = DEMO_PROJECT.tracks[0] as MidiTrack;
    const project: Project = {
      ...DEMO_PROJECT,
      tracks: [
        { ...firstTrack, clips: [] },
        {
          ...firstTrack,
          id: "trk-empty-clip",
          name: "Empty Clip",
          clips: [
            {
              id: "clip-empty",
              trackId: "trk-empty-clip",
              name: "Empty",
              startBeat: 0,
              durationBeats: 4,
              locked: false,
              notes: [],
            },
          ],
        },
      ],
    };

    expect(projectHasExportableMidi(project)).toBe(false);
  });

  it("projectHasExportableMidi returns true for loop-expanded MIDI notes", () => {
    const firstTrack = DEMO_PROJECT.tracks[0] as MidiTrack;
    const project: Project = {
      ...DEMO_PROJECT,
      tracks: [
        {
          ...firstTrack,
          clips: [
            {
              id: "clip-looped",
              trackId: firstTrack.id,
              name: "Looped",
              startBeat: 0,
              durationBeats: 8,
              loopLengthBeats: 4,
              locked: false,
              notes: [
                { id: "n-loop", pitch: 60, startBeat: 0, durationBeats: 1, velocity: 100 },
              ],
            },
          ],
        },
      ],
    };

    expect(projectHasExportableMidi(project)).toBe(true);
  });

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

  it("exports expanded notes for looped MIDI clips", () => {
    const firstTrack = DEMO_PROJECT.tracks[0] as MidiTrack;
    const project: Project = {
      ...DEMO_PROJECT,
      tracks: [
        {
          ...firstTrack,
          clips: [
            {
              id: "clip-looped-export",
              trackId: firstTrack.id,
              name: "Looped",
              startBeat: 0,
              durationBeats: 8,
              loopLengthBeats: 4,
              locked: false,
              notes: [
                { id: "n-loop", pitch: 60, startBeat: 0, durationBeats: 1, velocity: 100 },
              ],
            },
          ],
        },
        ...DEMO_PROJECT.tracks.slice(1),
      ],
    };

    const midi = new Midi(exportProjectMidi(project));
    const loopedTrack = midi.tracks[0];
    const pitches = loopedTrack.notes.map((note) => note.midi);
    const starts = loopedTrack.notes.map((note) => note.time);

    expect(pitches.filter((pitch) => pitch === 60)).toHaveLength(2);
    expect(starts).toContain(0);
    expect(starts.some((start) => Math.abs(start - (60 / project.tempo) * 4) < 0.001))
      .toBe(true);
  });

  it("exports GM program and drum channel per track instrument", () => {
    const project: Project = {
      ...DEMO_PROJECT,
      lengthBars: 1,
      tracks: [
        {
          id: "trk-drums",
          name: "Drums",
          kind: "midi",
          instrumentId: "drum-kit",
          mute: false,
          solo: false,
          volume: 1,
          pan: 0,
          locked: false,
          inserts: createDefaultTrackInserts(),
          automation: createDefaultTrackAutomation(),
          sends: createDefaultTrackSends(),
          clips: [
            {
              id: "clip-drums",
              trackId: "trk-drums",
              name: "Beat",
              startBeat: 0,
              durationBeats: 4,
              locked: false,
              notes: [
                { id: "n1", pitch: 36, startBeat: 0, durationBeats: 1, velocity: 100 },
              ],
            },
          ],
        },
        {
          id: "trk-bass",
          name: "Bass",
          kind: "midi",
          instrumentId: "sub-bass",
          mute: false,
          solo: false,
          volume: 1,
          pan: 0,
          locked: false,
          inserts: createDefaultTrackInserts(),
          automation: createDefaultTrackAutomation(),
          sends: createDefaultTrackSends(),
          clips: [
            {
              id: "clip-bass",
              trackId: "trk-bass",
              name: "Bass",
              startBeat: 0,
              durationBeats: 4,
              locked: false,
              notes: [
                { id: "n2", pitch: 36, startBeat: 0, durationBeats: 1, velocity: 100 },
              ],
            },
          ],
        },
      ],
    };

    const midi = new Midi(exportProjectMidi(project));
    const drumTrack = midi.tracks.find((track) => track.name === "Drums");
    const bassTrack = midi.tracks.find((track) => track.name === "Bass");

    expect(drumTrack?.instrument.number).toBe(0);
    expect(drumTrack?.channel).toBe(9);
    expect(bassTrack?.instrument.number).toBe(38);
    expect(bassTrack?.channel).toBe(0);
  });
});

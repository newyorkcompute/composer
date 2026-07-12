import { describe, expect, it } from "vitest";
import { DEMO_PROJECT } from "./demo";
import { DEMO_AUDIO_TRACK } from "./test-fixtures";
import {
  isPreviewOnlyClip,
  NoMidiTrackError,
  resolveMidiTrackForTool,
} from "./helpers";
import { createInitialStore, projectReducer } from "./store";

describe("project helpers", () => {
  it("resolves MIDI tracks by tool semantics, not audio selection", () => {
    let store = createInitialStore();
    store = {
      ...store,
      committed: {
        ...store.committed,
        tracks: [...store.committed.tracks, DEMO_AUDIO_TRACK],
        selection: {
          ...store.committed.selection,
          trackIds: ["trk-vox"],
        },
      },
    };

    const drums = resolveMidiTrackForTool(store.committed, "generateDrums", ["trk-vox"]);
    expect(drums.kind).toBe("midi");
    expect(drums.name).toBe("Drums");

    const bass = resolveMidiTrackForTool(store.committed, "generateBass", ["trk-vox"]);
    expect(bass.name).toBe("Bass");
  });

  it("falls back to first MIDI track when selection is empty", () => {
    const track = resolveMidiTrackForTool(DEMO_PROJECT, "generateChords", []);
    expect(track.kind).toBe("midi");
  });

  it("throws when no MIDI tracks exist", () => {
    const audioOnly = {
      ...DEMO_PROJECT,
      tracks: [DEMO_AUDIO_TRACK],
    };
    expect(() =>
      resolveMidiTrackForTool(audioOnly, "generateDrums", []),
    ).toThrow(NoMidiTrackError);
  });

  it("detects preview-only clips", () => {
    let store = createInitialStore();
    const patch = {
      type: "addMidiClip" as const,
      trackId: "trk-drums",
      clip: {
        id: "clip-preview",
        trackId: "trk-drums",
        name: "Preview",
        startBeat: 0,
        durationBeats: 4,
        locked: false,
        notes: [],
      },
    };
    store = projectReducer(store, {
      type: "START_PREVIEW",
      transaction: {
        takes: [{ id: "t1", name: "Take", patches: [patch] }],
        activeTakeId: "t1",
      },
    });

    expect(isPreviewOnlyClip(store, "trk-drums", "clip-preview")).toBe(true);
    expect(isPreviewOnlyClip(store, "trk-drums", "clip-drums-drop1")).toBe(false);
  });
});

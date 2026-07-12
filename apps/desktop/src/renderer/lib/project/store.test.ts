import { describe, expect, it } from "vitest";
import { DEMO_PROJECT } from "./demo";
import {
  createInitialStore,
  getActiveTake,
  projectReducer,
  resolveProject,
} from "./store";

describe("projectReducer", () => {
  it("loads a project with clean history and no preview", () => {
    let state = createInitialStore();
    state = projectReducer(state, {
      type: "SET_TRACK_MUTE",
      trackId: "trk-drums",
      mute: true,
    });
    state = projectReducer(state, {
      type: "START_PREVIEW",
      transaction: {
        takes: [],
        activeTakeId: "missing",
      },
    });

    const project = { ...DEMO_PROJECT, name: "Loaded Project" };
    state = projectReducer(state, { type: "LOAD_PROJECT", project });

    expect(state.committed.name).toBe("Loaded Project");
    expect(state.past).toEqual([]);
    expect(state.future).toEqual([]);
    expect(state.preview).toBeNull();
  });

  it("tracks mute, solo, and volume immutably", () => {
    let state = createInitialStore();
    state = projectReducer(state, {
      type: "SET_TRACK_MUTE",
      trackId: "trk-drums",
      mute: true,
    });
    const drums = state.committed.tracks.find((t) => t.id === "trk-drums");
    expect(drums?.mute).toBe(true);
    expect(DEMO_PROJECT.tracks.find((t) => t.id === "trk-drums")?.mute).toBe(false);

    state = projectReducer(state, {
      type: "SET_TRACK_SOLO",
      trackId: "trk-bass",
      solo: true,
    });
    expect(state.committed.tracks.find((t) => t.id === "trk-bass")?.solo).toBe(true);
    expect(state.committed.tracks.find((t) => t.id === "trk-drums")?.solo).toBe(false);

    state = projectReducer(state, {
      type: "SET_TRACK_VOLUME",
      trackId: "trk-lead",
      volume: 1.5,
    });
    expect(state.committed.tracks.find((t) => t.id === "trk-lead")?.volume).toBe(1);
  });

  it("supports preview apply and reject", () => {
    let state = createInitialStore();
    const patch = {
      type: "addMidiClip" as const,
      trackId: "trk-drums",
      clip: {
        id: "clip-test",
        trackId: "trk-drums",
        name: "Test",
        startBeat: 0,
        durationBeats: 4,
        locked: false,
        notes: [],
      },
    };
    state = projectReducer(state, {
      type: "START_PREVIEW",
      transaction: {
        takes: [{ id: "t1", name: "Take 1", patches: [patch] }],
        activeTakeId: "t1",
      },
    });
    expect(resolveProject(state).tracks.find((t) => t.id === "trk-drums")?.kind).toBe("midi");
    const previewClips =
      resolveProject(state).tracks.find((t) => t.id === "trk-drums" && t.kind === "midi")
        ?.clips.length ?? 0;
    expect(previewClips).toBe(2);

    state = projectReducer(state, { type: "APPLY_PREVIEW" });
    expect(state.preview).toBeNull();
    expect(state.committed.tracks.find((t) => t.id === "trk-drums" && t.kind === "midi")?.clips)
      .toHaveLength(2);

    state = projectReducer(state, {
      type: "START_PREVIEW",
      transaction: {
        takes: [{ id: "t2", name: "Take 2", patches: [patch] }],
        activeTakeId: "t2",
      },
    });
    state = projectReducer(state, { type: "REJECT_PREVIEW" });
    expect(state.preview).toBeNull();
    expect(state.committed.tracks.find((t) => t.id === "trk-drums" && t.kind === "midi")?.clips)
      .toHaveLength(2);
  });

  it("undo and redo committed changes", () => {
    let state = createInitialStore();
    const originalVolume = state.committed.tracks[0].volume;
    state = projectReducer(state, {
      type: "SET_TRACK_VOLUME",
      trackId: state.committed.tracks[0].id,
      volume: 0.25,
    });
    expect(state.past).toHaveLength(1);
    state = projectReducer(state, { type: "UNDO" });
    expect(state.committed.tracks[0].volume).toBe(originalVolume);
    state = projectReducer(state, { type: "REDO" });
    expect(state.committed.tracks[0].volume).toBe(0.25);
  });

  it("switches active preview take", () => {
    let state = createInitialStore();
    state = projectReducer(state, {
      type: "START_PREVIEW",
      transaction: {
        takes: [
          { id: "a", name: "A", patches: [] },
          { id: "b", name: "B", patches: [] },
        ],
        activeTakeId: "a",
      },
    });
    state = projectReducer(state, { type: "SET_ACTIVE_TAKE", takeId: "b" });
    expect(getActiveTake(state)?.id).toBe("b");
  });

  it("adds midi and audio tracks with clips", () => {
    let state = createInitialStore();
    const midiTrack = {
      id: "trk-new-midi",
      name: "New MIDI",
      kind: "midi" as const,
      mute: false,
      solo: false,
      volume: 0.8,
      locked: false,
      clips: [],
    };
    state = projectReducer(state, { type: "ADD_MIDI_TRACK", track: midiTrack });
    expect(state.committed.tracks.some((t) => t.id === "trk-new-midi")).toBe(true);

    const audioTrack = {
      id: "trk-new-audio",
      name: "New Audio",
      kind: "audio" as const,
      mute: false,
      solo: false,
      volume: 0.8,
      locked: false,
      clips: [],
    };
    state = projectReducer(state, { type: "ADD_AUDIO_TRACK", track: audioTrack });

    const clip = {
      id: "clip-audio-1",
      trackId: "trk-new-audio",
      name: "Sample",
      startBeat: 0,
      durationBeats: 8,
      assetPath: "blob:test",
      locked: false,
    };
    state = projectReducer(state, {
      type: "ADD_AUDIO_CLIP",
      trackId: "trk-new-audio",
      clip,
    });
    const audio = state.committed.tracks.find((t) => t.id === "trk-new-audio");
    expect(audio?.kind).toBe("audio");
    if (audio?.kind === "audio") {
      expect(audio.clips).toHaveLength(1);
    }
    expect(state.past.length).toBeGreaterThan(0);
  });

  it("commits note edits via patches", () => {
    let state = createInitialStore();
    const trackId = "trk-drums";
    const clipId = "clip-drums-drop1";
    const newNotes = [
      { id: "n-new", pitch: 36, startBeat: 32, durationBeats: 0.25, velocity: 100 },
    ];
    state = projectReducer(state, {
      type: "COMMIT_PATCHES",
      patches: [{ type: "setMidiClipNotes", trackId, clipId, notes: newNotes }],
    });
    const track = state.committed.tracks.find((t) => t.id === trackId && t.kind === "midi");
    expect(track?.kind).toBe("midi");
    if (track?.kind !== "midi") return;
    const clip = track.clips.find((c) => c.id === clipId);
    expect(clip?.notes).toHaveLength(1);
    expect(clip?.notes[0]?.pitch).toBe(36);
  });

  it("undo and redo note move and delete edits", () => {
    let state = createInitialStore();
    const trackId = "trk-lead";
    const clipId = "clip-lead-hook";
    const track = state.committed.tracks.find(
      (t) => t.id === trackId && t.kind === "midi",
    );
    expect(track?.kind).toBe("midi");
    if (track?.kind !== "midi") return;
    const clip = track.clips.find((c) => c.id === clipId);
    expect(clip).toBeDefined();
    const originalNotes = clip!.notes.map((note) => ({ ...note }));

    const movedNotes = clip!.notes.map((note) =>
      note.id === "n-l1"
        ? { ...note, startBeat: 129, pitch: 71 }
        : note,
    );
    state = projectReducer(state, {
      type: "COMMIT_PATCHES",
      patches: [{ type: "setMidiClipNotes", trackId, clipId, notes: movedNotes }],
    });

    const movedTrack = state.committed.tracks.find(
      (t) => t.id === trackId && t.kind === "midi",
    );
    if (movedTrack?.kind !== "midi") return;
    const movedClip = movedTrack.clips.find((c) => c.id === clipId);
    expect(movedClip?.notes.find((n) => n.id === "n-l1")).toMatchObject({
      startBeat: 129,
      pitch: 71,
    });

    state = projectReducer(state, { type: "UNDO" });
    const restoredTrack = state.committed.tracks.find(
      (t) => t.id === trackId && t.kind === "midi",
    );
    if (restoredTrack?.kind !== "midi") return;
    expect(restoredTrack.clips.find((c) => c.id === clipId)?.notes).toEqual(
      originalNotes,
    );

    state = projectReducer(state, { type: "REDO" });
    const redoneTrack = state.committed.tracks.find(
      (t) => t.id === trackId && t.kind === "midi",
    );
    if (redoneTrack?.kind !== "midi") return;
    expect(redoneTrack.clips.find((c) => c.id === clipId)?.notes).toEqual(
      movedNotes,
    );

    const deletedNotes = movedNotes.filter((note) => note.id !== "n-l1");
    state = projectReducer(state, {
      type: "COMMIT_PATCHES",
      patches: [
        { type: "setMidiClipNotes", trackId, clipId, notes: deletedNotes },
      ],
    });
    const deletedTrack = state.committed.tracks.find(
      (t) => t.id === trackId && t.kind === "midi",
    );
    expect(deletedTrack?.kind).toBe("midi");
    if (deletedTrack?.kind !== "midi") return;
    const deletedClip = deletedTrack.clips.find((c) => c.id === clipId);
    expect(deletedClip?.notes.some((note) => note.id === "n-l1")).toBe(false);

    state = projectReducer(state, { type: "UNDO" });
    const undeletedTrack = state.committed.tracks.find(
      (t) => t.id === trackId && t.kind === "midi",
    );
    if (undeletedTrack?.kind !== "midi") return;
    expect(undeletedTrack.clips.find((c) => c.id === clipId)?.notes).toEqual(
      movedNotes,
    );
  });

  it("no-ops rename for empty or unchanged names without history", () => {
    let state = createInitialStore();
    const pastLen = state.past.length;
    state = projectReducer(state, {
      type: "RENAME_TRACK",
      trackId: "trk-drums",
      name: "   ",
    });
    expect(state.past).toHaveLength(pastLen);
    expect(state.committed.tracks.find((t) => t.id === "trk-drums")?.name).toBe("Drums");

    state = projectReducer(state, {
      type: "RENAME_TRACK",
      trackId: "trk-drums",
      name: "Drums",
    });
    expect(state.past).toHaveLength(pastLen);
  });

  it("renames tracks with undo support", () => {
    let state = createInitialStore();
    state = projectReducer(state, {
      type: "RENAME_TRACK",
      trackId: "trk-lead",
      name: "  Main Lead  ",
    });
    expect(state.committed.tracks.find((t) => t.id === "trk-lead")?.name).toBe("Main Lead");
    expect(state.past).toHaveLength(1);

    state = projectReducer(state, { type: "UNDO" });
    expect(state.committed.tracks.find((t) => t.id === "trk-lead")?.name).toBe("Lead");
  });

  it("removes track content, cleans selection, and clears preview", () => {
    let state = createInitialStore();
    state = projectReducer(state, {
      type: "SET_SELECTION",
      selection: {
        trackIds: ["trk-lead", "trk-drums"],
        clipIds: ["clip-lead-hook", "clip-drums-drop1"],
        noteIds: ["n-l1", "n-k1"],
        barRange: { startBar: 8, endBar: 16 },
      },
    });
    state = projectReducer(state, {
      type: "START_PREVIEW",
      transaction: {
        takes: [{ id: "t1", name: "Take", patches: [] }],
        activeTakeId: "t1",
      },
    });

    state = projectReducer(state, { type: "REMOVE_TRACK", trackId: "trk-lead" });
    expect(state.preview).toBeNull();
    expect(state.committed.tracks.some((t) => t.id === "trk-lead")).toBe(false);
    expect(state.committed.selection.trackIds).toEqual(["trk-drums"]);
    expect(state.committed.selection.clipIds).toEqual(["clip-drums-drop1"]);
    expect(state.committed.selection.noteIds).toEqual(["n-k1"]);
    expect(state.committed.selection.barRange).toEqual({ startBar: 8, endBar: 16 });
  });

  it("restores removed tracks and selection on undo", () => {
    let state = createInitialStore();
    const before = state.committed;
    state = projectReducer(state, {
      type: "SET_SELECTION",
      selection: {
        ...before.selection,
        trackIds: ["trk-arp"],
        clipIds: [],
        noteIds: [],
      },
    });
    state = projectReducer(state, { type: "REMOVE_TRACK", trackId: "trk-arp" });
    expect(state.committed.tracks).toHaveLength(4);

    state = projectReducer(state, { type: "UNDO" });
    expect(state.committed.tracks).toHaveLength(5);
    expect(state.committed.tracks.find((t) => t.id === "trk-arp")).toBeDefined();
    expect(state.committed.selection.trackIds).toEqual(["trk-arp"]);
  });

  it("cleans selection that points to a preview-only clip on a removed track", () => {
    let state = createInitialStore();
    state = projectReducer(state, {
      type: "START_PREVIEW",
      transaction: {
        takes: [
          {
            id: "preview-take",
            name: "Preview",
            patches: [
              {
                type: "addMidiClip",
                trackId: "trk-lead",
                clip: {
                  id: "preview-lead-clip",
                  trackId: "trk-lead",
                  name: "Preview Lead",
                  startBeat: 32,
                  durationBeats: 4,
                  locked: false,
                  notes: [
                    {
                      id: "preview-lead-note",
                      pitch: 69,
                      startBeat: 32,
                      durationBeats: 1,
                      velocity: 100,
                    },
                  ],
                },
              },
            ],
          },
        ],
        activeTakeId: "preview-take",
      },
    });
    state = projectReducer(state, {
      type: "SET_SELECTION",
      selection: {
        ...state.committed.selection,
        trackIds: ["trk-lead"],
        clipIds: ["preview-lead-clip"],
        noteIds: ["preview-lead-note"],
      },
    });

    state = projectReducer(state, { type: "REMOVE_TRACK", trackId: "trk-lead" });

    expect(state.preview).toBeNull();
    expect(state.committed.selection.trackIds).toEqual([]);
    expect(state.committed.selection.clipIds).toEqual([]);
    expect(state.committed.selection.noteIds).toEqual([]);
  });

  it("caps renamed track names", () => {
    let state = createInitialStore();
    const longName = "x".repeat(100);
    state = projectReducer(state, {
      type: "RENAME_TRACK",
      trackId: "trk-drums",
      name: longName,
    });
    expect(state.committed.tracks.find((t) => t.id === "trk-drums")?.name).toHaveLength(80);
  });
});

describe("DEMO_PROJECT", () => {
  it("starts with five MIDI tracks in canonical order", () => {
    expect(DEMO_PROJECT.tracks).toHaveLength(5);
    expect(DEMO_PROJECT.tracks.every((t) => t.kind === "midi")).toBe(true);
    expect(DEMO_PROJECT.tracks.map((t) => t.name)).toEqual([
      "Drums",
      "Chords",
      "Lead",
      "Bass",
      "Arp",
    ]);
    expect(DEMO_PROJECT.tracks.find((t) => t.id === "trk-arp")?.clips).toEqual([]);
  });
});

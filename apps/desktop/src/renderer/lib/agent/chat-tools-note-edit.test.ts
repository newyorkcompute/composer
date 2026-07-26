import { describe, expect, it, vi } from "vitest";

import {
  applyEditNotesOps,
  buildEditNotesResult,
  resolveEditNoteTargets,
  resolveTargetMidiClip,
} from "@/lib/agent/chat-tools-note-edit";
import { executeChatTool } from "@/lib/agent/chat-tools";
import { clipBoundsFromClip } from "@/lib/editor/piano-roll-note-edit";
import { DEMO_PROJECT, type MidiClip, type MidiNote } from "@/lib/project";
import { createInitialStore } from "@/lib/project/store";

const drumsClipId = "clip-drums-drop1";
const chordsClipId = "clip-chords-break";

function drumsClip(project = DEMO_PROJECT): MidiClip {
  const track = project.tracks.find((t) => t.id === "trk-drums");
  const clip = track?.kind === "midi"
    ? track.clips.find((c) => c.id === drumsClipId)
    : undefined;
  if (!clip) throw new Error("missing drums clip");
  return clip;
}

function projectWithClipSelected(clipId: string, noteIds: string[] = []) {
  return {
    ...DEMO_PROJECT,
    selection: {
      ...DEMO_PROJECT.selection,
      clipIds: [clipId],
      noteIds,
    },
  };
}

describe("resolveTargetMidiClip", () => {
  it("uses the single selected MIDI clip when clipId omitted", () => {
    const store = createInitialStore(projectWithClipSelected(drumsClipId));
    const result = resolveTargetMidiClip(store.committed, store);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.clip.id).toBe(drumsClipId);
    expect(result.trackId).toBe("trk-drums");
  });

  it("errors when no clip is selected and clipId omitted", () => {
    const store = createInitialStore(DEMO_PROJECT);
    const result = resolveTargetMidiClip(store.committed, store);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/No MIDI clip selected/);
  });

  it("resolves an explicit clipId", () => {
    const store = createInitialStore(DEMO_PROJECT);
    const result = resolveTargetMidiClip(store.committed, store, chordsClipId);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.trackId).toBe("trk-chords");
  });
});

describe("resolveEditNoteTargets", () => {
  const notes = drumsClip().notes;

  it("prefers explicit noteIds", () => {
    const result = resolveEditNoteTargets(notes, {
      noteIds: ["n-h1", "n-h2"],
      selectionNoteIds: ["n-k1"],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.noteIds).toEqual(["n-h1", "n-h2"]);
  });

  it("falls back to selection noteIds", () => {
    const result = resolveEditNoteTargets(notes, {
      selectionNoteIds: ["n-k1", "n-missing"],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.noteIds).toEqual(["n-k1"]);
  });

  it("filters by beat range and pitch when no note ids", () => {
    const result = resolveEditNoteTargets(notes, {
      explicitBeatRange: { startBeat: 32, endBeat: 34 },
      pitchMin: 42,
      pitchMax: 42,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.noteIds).toEqual(["n-h1", "n-h2"]);
  });

  it("uses selectionBeatRange only when not targeting by note id", () => {
    const withSelectionBar = resolveEditNoteTargets(notes, {
      selectionBeatRange: { startBeat: 32, endBeat: 34 },
      pitchMin: 42,
      pitchMax: 42,
    });
    expect(withSelectionBar.ok).toBe(true);
    if (!withSelectionBar.ok) return;
    expect(withSelectionBar.noteIds).toEqual(["n-h1", "n-h2"]);

    const withNoteIds = resolveEditNoteTargets(notes, {
      noteIds: ["n-k1"],
      selectionBeatRange: { startBeat: 100, endBeat: 104 },
    });
    expect(withNoteIds.ok).toBe(true);
    if (!withNoteIds.ok) return;
    expect(withNoteIds.noteIds).toEqual(["n-k1"]);
  });

  it("ignores piano-roll selection when tool provides barRange", () => {
    const result = resolveEditNoteTargets(notes, {
      selectionNoteIds: ["n-k1"],
      explicitBeatRange: { startBeat: 32, endBeat: 34 },
      pitchMin: 42,
      pitchMax: 42,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.noteIds).toEqual(["n-h1", "n-h2"]);
  });

  it("errors when no targets and no filters", () => {
    const result = resolveEditNoteTargets(notes, {});
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/No note targets/);
  });

  it("errors when filters match nothing", () => {
    const result = resolveEditNoteTargets(notes, {
      pitchMin: 100,
      pitchMax: 101,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/No notes matched/);
  });
});

describe("applyEditNotesOps", () => {
  const notes = drumsClip().notes;
  const bounds = clipBoundsFromClip(drumsClip());

  it("scales velocity", () => {
    const next = applyEditNotesOps(
      notes,
      ["n-h1"],
      [{ type: "scaleVelocity", factor: 0.5 }],
      bounds,
    );
    const hat = next.find((n) => n.id === "n-h1");
    expect(hat?.velocity).toBe(35);
  });

  it("transposes pitches", () => {
    const next = applyEditNotesOps(
      notes,
      ["n-k1"],
      [{ type: "transpose", semitones: -12 }],
      bounds,
    );
    expect(next.find((n) => n.id === "n-k1")?.pitch).toBe(24);
  });

  it("deletes notes", () => {
    const next = applyEditNotesOps(
      notes,
      ["n-h1", "n-h2"],
      [{ type: "delete" }],
      bounds,
    );
    expect(next.map((n) => n.id)).toEqual(["n-k1", "n-k2", "n-s1"]);
  });

  it("shortens note ends", () => {
    const longNotes: MidiNote[] = [
      {
        id: "n-long",
        pitch: 60,
        startBeat: 96,
        durationBeats: 4,
        velocity: 80,
      },
    ];
    const clipBounds = clipBoundsFromClip({
      startBeat: 96,
      durationBeats: 32,
    });
    const next = applyEditNotesOps(
      longNotes,
      ["n-long"],
      [{ type: "shorten", endBeat: 97 }],
      clipBounds,
    );
    expect(next[0]?.durationBeats).toBe(1);
  });
});

describe("buildEditNotesResult", () => {
  it("builds a setMidiClipNotes preview patch for bar-scoped velocity scale", () => {
    const store = createInitialStore(projectWithClipSelected(drumsClipId));
    const result = buildEditNotesResult({
      store,
      // Bars 8-9 → beats 32-36 at 4/4
      barRange: { startBar: 8, endBar: 9 },
      pitchMin: 42,
      pitchMax: 42,
      ops: [{ type: "scaleVelocity", factor: 0.5 }],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.editedNoteCount).toBe(2);
    expect(result.patches).toHaveLength(1);
    expect(result.patches[0]?.type).toBe("setMidiClipNotes");
    if (result.patches[0]?.type === "setMidiClipNotes") {
      const hats = result.patches[0].notes.filter((n) => n.pitch === 42);
      expect(hats.every((n) => n.velocity <= 35)).toBe(true);
      const kick = result.patches[0].notes.find((n) => n.id === "n-k1");
      expect(kick?.velocity).toBe(110);
    }
  });

  it("uses selection noteIds without applying selection barRange", () => {
    const store = createInitialStore(
      projectWithClipSelected(chordsClipId, ["n-c1"]),
    );
    // DEMO selection barRange is bars 8-16; chords clip starts at bar 24.
    const result = buildEditNotesResult({
      store,
      ops: [{ type: "transpose", semitones: -12 }],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.editedNoteCount).toBe(1);
    if (result.patches[0]?.type === "setMidiClipNotes") {
      expect(result.patches[0].notes.find((n) => n.id === "n-c1")?.pitch).toBe(
        45,
      );
    }
  });

  it("rejects no-op edits", () => {
    const store = createInitialStore(projectWithClipSelected(drumsClipId));
    const result = buildEditNotesResult({
      store,
      noteIds: ["n-k1"],
      ops: [{ type: "setVelocity", velocity: 110 }],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/would not change/);
  });
});

describe("executeChatTool editNotes", () => {
  it("dispatches START_PREVIEW with setMidiClipNotes", async () => {
    const store = createInitialStore(projectWithClipSelected(drumsClipId));
    const dispatch = vi.fn();
    const result = await executeChatTool(
      "editNotes",
      {
        barRange: { startBar: 8, endBar: 9 },
        pitchMin: 42,
        pitchMax: 42,
        ops: [{ type: "scaleVelocity", factor: 0.5 }],
      },
      {
        getStore: () => store,
        dispatch,
        getProjectGeneration: () => 0,
      },
    );
    expect(result.status).toBe("preview-created");
    expect(result.tool).toBe("editNotes");
    expect(result.editedNoteCount).toBe(2);
    expect(dispatch).toHaveBeenCalledWith({
      type: "START_PREVIEW",
      transaction: expect.objectContaining({
        takes: [
          expect.objectContaining({
            name: "Note edits",
            patches: [
              expect.objectContaining({
                type: "setMidiClipNotes",
                trackId: "trk-drums",
                clipId: drumsClipId,
              }),
            ],
          }),
        ],
      }),
    });
  });

  it("returns ok:false when targets are missing", async () => {
    const store = createInitialStore(DEMO_PROJECT);
    const dispatch = vi.fn();
    const result = await executeChatTool(
      "editNotes",
      { ops: [{ type: "delete" }] },
      {
        getStore: () => store,
        dispatch,
        getProjectGeneration: () => 0,
      },
    );
    expect(result.ok).toBe(false);
    expect(dispatch).not.toHaveBeenCalled();
  });
});

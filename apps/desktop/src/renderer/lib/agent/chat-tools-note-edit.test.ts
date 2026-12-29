import { describe, expect, it, vi } from "vitest";

import {
  applyEditNotesOps,
  buildEditNotesResult,
  resolveEditNoteTargets,
  resolveTargetMidiClip,
} from "@/lib/agent/chat-tools-note-edit";
import { executeChatTool } from "@/lib/agent/chat-tools";
import { buildMidiExcerptResult } from "@/lib/agent/midi-excerpt";
import { buildScopedOverview } from "@/lib/agent/scoped-overview";
import { clipBoundsFromClip } from "@/lib/editor/piano-roll-note-edit";
import {
  DEMO_PROJECT,
  expandedMidiClipNotesOverlappingRange,
  type MidiClip,
  type MidiNote,
} from "@composer/song";
import { DEFAULT_AUDIO_CLIP_FIELDS } from "@composer/song/types";
import { DEMO_AUDIO_TRACK } from "@composer/song/test-fixtures";
import { createInitialStore } from "@composer/song/store";
import { chatToolDeps } from "../../../test/chat-tool-deps";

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

function projectWithLockedDrumsAndUnlockedOverlap() {
  const lockedDrums = {
    ...drumsClip(),
    locked: true,
  };
  const unlockedOverlap = {
    id: "clip-drums-alt",
    trackId: "trk-drums",
    name: "Alt Drums",
    startBeat: 32,
    durationBeats: 64,
    locked: false,
    notes: [
      { id: "n-alt", pitch: 36, startBeat: 32, durationBeats: 0.25, velocity: 100 },
    ],
  };
  return {
    ...DEMO_PROJECT,
    tracks: DEMO_PROJECT.tracks.map((track) =>
      track.id === "trk-drums" && track.kind === "midi"
        ? { ...track, clips: [lockedDrums, unlockedOverlap] }
        : track,
    ),
    selection: {
      ...DEMO_PROJECT.selection,
      clipIds: [drumsClipId],
      barRange: { startBar: 8, endBar: 16 },
    },
  };
}

describe("resolveTargetMidiClip", () => {
  it("uses the single selected MIDI clip when clipId omitted", () => {
    const store = createInitialStore(projectWithClipSelected(drumsClipId));
    const result = resolveTargetMidiClip(store.committed);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.clip.id).toBe(drumsClipId);
    expect(result.trackId).toBe("trk-drums");
  });

  it("errors when no clip is selected and bar range is missing", () => {
    const store = createInitialStore({
      ...DEMO_PROJECT,
      selection: {
        ...DEMO_PROJECT.selection,
        clipIds: [],
        barRange: null,
      },
    });
    const result = resolveTargetMidiClip(store.committed);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/No MIDI clip selected/);
  });

  it("resolves an explicit clipId", () => {
    const store = createInitialStore(DEMO_PROJECT);
    const result = resolveTargetMidiClip(store.committed, chordsClipId);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.trackId).toBe("trk-chords");
  });

  it("rejects clipId on the wrong trackId", () => {
    const store = createInitialStore(DEMO_PROJECT);
    const result = resolveTargetMidiClip(
      store.committed,
      chordsClipId,
      "trk-drums",
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/not on track/);
  });

  it("resolves a single committed clip overlapping barRange when nothing is selected", () => {
    const store = createInitialStore({
      ...DEMO_PROJECT,
      selection: {
        ...DEMO_PROJECT.selection,
        clipIds: [],
        barRange: { startBar: 8, endBar: 16 },
      },
    });
    const result = resolveTargetMidiClip(
      store.committed,
      undefined,
      "trk-drums",
      { startBar: 8, endBar: 16 },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.clip.id).toBe(drumsClipId);
  });

  it("returns bounded candidates when multiple clips overlap the bar range", () => {
    const store = createInitialStore(DEMO_PROJECT);
    const result = resolveTargetMidiClip(
      store.committed,
      undefined,
      undefined,
      { startBar: 0, endBar: 48 },
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/Multiple MIDI clips overlap/);
    expect(result.error).toMatch(/clipId:/);
  });

  it("resolves by bar range when many MIDI tracks exist but only one overlaps", () => {
    const store = createInitialStore({
      ...DEMO_PROJECT,
      selection: {
        ...DEMO_PROJECT.selection,
        clipIds: [],
        barRange: { startBar: 20, endBar: 24 },
      },
    });
    const result = resolveTargetMidiClip(store.committed);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.clip.id).toBe(drumsClipId);
  });

  it("fails fast when audio is selected without trackId even if MIDI overlaps bar range", () => {
    const store = createInitialStore({
      ...DEMO_PROJECT,
      tracks: [
        ...DEMO_PROJECT.tracks,
        {
          ...DEMO_AUDIO_TRACK,
          clips: [
            {
              id: "clip-audio-sel",
              trackId: "trk-vox",
              name: "Vox",
              startBeat: 32,
              durationBeats: 32,
              assetPath: "assets/vox.wav",
              locked: false,
              ...DEFAULT_AUDIO_CLIP_FIELDS,
            },
          ],
        },
      ],
      selection: {
        ...DEMO_PROJECT.selection,
        clipIds: ["clip-audio-sel"],
        barRange: { startBar: 8, endBar: 16 },
      },
    });
    const result = resolveTargetMidiClip(store.committed);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/not a MIDI clip/);
  });

  it("uses bar-range fallback on trackId when audio is selected", () => {
    const store = createInitialStore({
      ...DEMO_PROJECT,
      tracks: [
        ...DEMO_PROJECT.tracks,
        {
          ...DEMO_AUDIO_TRACK,
          clips: [
            {
              id: "clip-audio-sel",
              trackId: "trk-vox",
              name: "Vox",
              startBeat: 32,
              durationBeats: 32,
              assetPath: "assets/vox.wav",
              locked: false,
              ...DEFAULT_AUDIO_CLIP_FIELDS,
            },
          ],
        },
      ],
      selection: {
        ...DEMO_PROJECT.selection,
        clipIds: ["clip-audio-sel"],
        barRange: { startBar: 8, endBar: 16 },
      },
    });
    const result = resolveTargetMidiClip(
      store.committed,
      undefined,
      "trk-drums",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.clip.id).toBe(drumsClipId);
  });

  it("fails fast for stale selected clip ids without trackId", () => {
    const store = createInitialStore({
      ...DEMO_PROJECT,
      selection: {
        ...DEMO_PROJECT.selection,
        clipIds: ["clip-deleted-stale"],
        barRange: { startBar: 8, endBar: 16 },
      },
    });
    const result = resolveTargetMidiClip(store.committed);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/not a MIDI clip/);
  });

  it("errors when the only selected MIDI clip is locked instead of falling back", () => {
    const store = createInitialStore(projectWithLockedDrumsAndUnlockedOverlap());
    const result = resolveTargetMidiClip(store.committed);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/Drop Drums.*is locked/);
  });

  it("errors for locked selected clip even when trackId matches", () => {
    const store = createInitialStore(projectWithLockedDrumsAndUnlockedOverlap());
    const result = resolveTargetMidiClip(
      store.committed,
      undefined,
      "trk-drums",
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/Drop Drums.*is locked/);
  });

  it("allows trackId bar-range fallback when locked selection is on another track", () => {
    const chordsTrack = DEMO_PROJECT.tracks.find((t) => t.id === "trk-chords");
    if (chordsTrack?.kind !== "midi") throw new Error("missing chords track");
    const lockedChords = { ...chordsTrack.clips[0], locked: true };
    const project = {
      ...DEMO_PROJECT,
      tracks: DEMO_PROJECT.tracks.map((track) =>
        track.id === "trk-chords" && track.kind === "midi"
          ? { ...track, clips: [lockedChords] }
          : track,
      ),
      selection: {
        ...DEMO_PROJECT.selection,
        clipIds: [chordsClipId],
        barRange: { startBar: 8, endBar: 16 },
      },
    };
    const store = createInitialStore(project);
    const result = resolveTargetMidiClip(
      store.committed,
      undefined,
      "trk-drums",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.clip.id).toBe(drumsClipId);
  });

  it("lists bounded locked candidates when multiple locked MIDI clips are selected", () => {
    const lockedDrums = { ...drumsClip(), locked: true };
    const lockedChordsTrack = DEMO_PROJECT.tracks.find((t) => t.id === "trk-chords");
    const lockedChords =
      lockedChordsTrack?.kind === "midi"
        ? { ...lockedChordsTrack.clips[0], locked: true }
        : undefined;
    if (!lockedChords) throw new Error("missing chords clip");
    const store = createInitialStore({
      ...DEMO_PROJECT,
      tracks: DEMO_PROJECT.tracks.map((track) => {
        if (track.id === "trk-drums" && track.kind === "midi") {
          return { ...track, clips: [lockedDrums] };
        }
        if (track.id === "trk-chords" && track.kind === "midi") {
          return { ...track, clips: [lockedChords] };
        }
        return track;
      }),
      selection: {
        ...DEMO_PROJECT.selection,
        clipIds: [drumsClipId, chordsClipId],
        barRange: { startBar: 8, endBar: 16 },
      },
    });
    const result = resolveTargetMidiClip(store.committed);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/locked/);
    expect(result.error).toMatch(/clipId:/);
    expect(result.error).toMatch(/Drop Drums/);
    expect(result.error).toMatch(/Pad Stabs/);
  });

  it("uses the valid selected MIDI clip when another selected clip is locked", () => {
    const lockedChordsTrack = DEMO_PROJECT.tracks.find((t) => t.id === "trk-chords");
    const lockedChords =
      lockedChordsTrack?.kind === "midi"
        ? { ...lockedChordsTrack.clips[0], locked: true }
        : undefined;
    if (!lockedChords) throw new Error("missing chords clip");
    const store = createInitialStore({
      ...DEMO_PROJECT,
      tracks: DEMO_PROJECT.tracks.map((track) =>
        track.id === "trk-chords" && track.kind === "midi"
          ? { ...track, clips: [lockedChords] }
          : track,
      ),
      selection: {
        ...DEMO_PROJECT.selection,
        clipIds: [drumsClipId, chordsClipId],
        barRange: { startBar: 8, endBar: 16 },
      },
    });
    const result = resolveTargetMidiClip(store.committed);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.clip.id).toBe(drumsClipId);
  });

  it("returns locked error for explicit clipId", () => {
    const lockedDrums = { ...drumsClip(), locked: true };
    const store = createInitialStore({
      ...DEMO_PROJECT,
      tracks: DEMO_PROJECT.tracks.map((track) =>
        track.id === "trk-drums" && track.kind === "midi"
          ? { ...track, clips: [lockedDrums] }
          : track,
      ),
    });
    const result = resolveTargetMidiClip(store.committed, drumsClipId);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/Drop Drums.*is locked/);
  });
});

describe("resolveEditNoteTargets", () => {
  const clip = drumsClip();

  it("prefers explicit noteIds", () => {
    const result = resolveEditNoteTargets(clip, {
      noteIds: ["n-h1", "n-h2"],
      selectionNoteIds: ["n-k1"],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.noteIds).toEqual(["n-h1", "n-h2"]);
  });

  it("falls back to selection noteIds", () => {
    const result = resolveEditNoteTargets(clip, {
      selectionNoteIds: ["n-k1", "n-missing"],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.noteIds).toEqual(["n-k1"]);
  });

  it("uses selectionBeatRange only when not targeting by note id", () => {
    const withSelectionBar = resolveEditNoteTargets(clip, {
      selectionBeatRange: { startBeat: 32, endBeat: 34 },
      pitchMin: 42,
      pitchMax: 42,
    });
    expect(withSelectionBar.ok).toBe(true);
    if (!withSelectionBar.ok) return;
    expect(withSelectionBar.noteIds).toEqual(["n-h1", "n-h2"]);

    const withNoteIds = resolveEditNoteTargets(clip, {
      noteIds: ["n-k1"],
      selectionBeatRange: { startBeat: 100, endBeat: 104 },
    });
    expect(withNoteIds.ok).toBe(true);
    if (!withNoteIds.ok) return;
    expect(withNoteIds.noteIds).toEqual(["n-k1"]);
  });

  it("ignores piano-roll selection when tool provides barRange", () => {
    const result = resolveEditNoteTargets(clip, {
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
    const result = resolveEditNoteTargets(clip, {});
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/No note targets/);
  });

  it("errors when filters match nothing", () => {
    const result = resolveEditNoteTargets(clip, {
      pitchMin: 100,
      pitchMax: 101,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/No notes matched/);
  });
});

describe("resolveEditNoteTargets on looped clips", () => {
  const loopClip: MidiClip = {
    id: "clip-looped-edit",
    trackId: "trk-drums",
    name: "Looped",
    startBeat: 0,
    durationBeats: 64,
    loopLengthBeats: 4,
    locked: false,
    notes: [{ id: "n-src", pitch: 60, startBeat: 0, durationBeats: 1, velocity: 100 }],
  };

  it("errors instead of falling back to the whole clip when the bar range misses", () => {
    const result = resolveEditNoteTargets(loopClip, {
      explicitBeatRange: { startBeat: 100, endBeat: 104 },
    });
    expect(result.ok).toBe(false);
  });

  it("combines loop-mapped bar range with pitch filter on source notes", () => {
    const clip: MidiClip = {
      ...loopClip,
      notes: [
        { id: "n-src", pitch: 60, startBeat: 0, durationBeats: 1, velocity: 100 },
        { id: "n-other", pitch: 72, startBeat: 1, durationBeats: 1, velocity: 100 },
      ],
    };
    const result = resolveEditNoteTargets(clip, {
      explicitBeatRange: { startBeat: 32, endBeat: 48 },
      pitchMin: 72,
      pitchMax: 72,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.noteIds).toEqual(["n-other"]);
  });
});

describe("buildEditNotesResult on looped clips", () => {
  const loopClip: MidiClip = {
    id: "clip-looped-edit",
    trackId: "trk-drums",
    name: "Looped",
    startBeat: 0,
    durationBeats: 64,
    loopLengthBeats: 4,
    locked: false,
    notes: [{ id: "n-src", pitch: 60, startBeat: 0, durationBeats: 1, velocity: 100 }],
  };

  function loopProject(noteIds: string[] = ["n-src"]) {
    return {
      ...DEMO_PROJECT,
      tracks: DEMO_PROJECT.tracks.map((track) =>
        track.id === "trk-drums" && track.kind === "midi"
          ? { ...track, clips: [loopClip] }
          : track,
      ),
      selection: {
        ...DEMO_PROJECT.selection,
        clipIds: ["clip-looped-edit"],
        noteIds,
        barRange: { startBar: 8, endBar: 12 },
      },
    };
  }

  it("edits one source note for a later loop window and updates all playback repeats", async () => {
    const store = createInitialStore(loopProject());
    const result = buildEditNotesResult({
      store,
      barRange: { startBar: 8, endBar: 12 },
      ops: [{ type: "setVelocity", velocity: 50 }],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.editedNoteCount).toBe(1);
    const patch = result.patches[0];
    if (patch?.type !== "setMidiClipNotes") throw new Error("expected note patch");
    expect(patch.notes.find((note) => note.id === "n-src")?.velocity).toBe(50);

    const playback = expandedMidiClipNotesOverlappingRange(
      { ...loopClip, notes: patch.notes },
      32,
      48,
      128,
    );
    expect(playback.totalCount).toBeGreaterThan(1);
    expect(playback.notes.every((note) => note.velocity === 50)).toBe(true);
  });

  it("aligns stats, excerpt, and editNotes for bars 9–12", async () => {
    const project = loopProject();
    const summary = buildScopedOverview(project).clipSummaries.find(
      (clip) => clip.clipId === "clip-looped-edit",
    );
    expect(summary?.midiStats?.noteCountInScope).toBeGreaterThan(1);
    expect(summary?.midiStats?.selectedNoteCount).toBe(1);

    const excerpt = buildMidiExcerptResult(project, { startBar: 8, endBar: 12 }, {
      trackId: "trk-drums",
    });
    expect(excerpt.tracks[0]?.totalNotesInScope).toBeGreaterThan(1);

    const store = createInitialStore(project);
    const midiNotes = await executeChatTool(
      "getMidiNotes",
      { barRange: { startBar: 8, endBar: 12 }, trackId: "trk-drums" },
      { getStore: () => store, dispatch: vi.fn(), getProjectGeneration: () => 0 },
    );
    expect(
      (midiNotes as { tracks: Array<{ totalNotesInScope?: number }> }).tracks[0]
        ?.totalNotesInScope,
    ).toBeGreaterThan(1);
  });
});

describe("applyEditNotesOps", () => {
  const notes = drumsClip().notes;
  const bounds = clipBoundsFromClip(drumsClip());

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

  it("does not lengthen notes that already end sooner", () => {
    const short: MidiNote = { id: "n", pitch: 60, startBeat: 96, durationBeats: 1, velocity: 80 };
    const next = applyEditNotesOps(
      [short],
      ["n"],
      [{ type: "shorten", endBeat: 100 }],
      clipBoundsFromClip({ startBeat: 96, durationBeats: 32 }),
    );
    expect(next).toEqual([short]);
  });
});

describe("chords", () => {
  const chord = [60, 64, 67].map((pitch) => ({
    id: `n-${pitch}`,
    pitch,
    startBeat: 96,
    durationBeats: 1,
    velocity: 80,
  }));
  const ids = chord.map(({ id }) => id);
  const bounds = clipBoundsFromClip({ startBeat: 96, durationBeats: 32 });

  it("arpeggiates a chord and edits the new notes with the next op", () => {
    const next = applyEditNotesOps(
      chord,
      ids,
      [
        { type: "arpeggiate", direction: "up", speed: "1/16", octaves: 1 },
        { type: "setVelocity", velocity: 50 },
      ],
      bounds,
    );
    expect(next.map(({ pitch, startBeat, velocity }) => [pitch, startBeat, velocity])).toEqual([
      [60, 96, 50],
      [64, 96.25, 50],
      [67, 96.5, 50],
      [60, 96.75, 50],
    ]);
  });

  it("strums the target notes and leaves the others in place", () => {
    const next = applyEditNotesOps(
      chord,
      ids.slice(0, 2),
      [{ type: "strum", direction: "down", amount: 1 }],
      bounds,
    );
    expect(next.map(({ id }) => id)).toEqual(ids);
    expect(next.map(({ startBeat }) => startBeat)).toEqual([96.1, 96, 96]);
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

  it("rejects an arpeggio with too many notes, even when a later op removes them", () => {
    const chord = [60, 64, 67].map((pitch) => ({
      id: `n-${pitch}`,
      pitch,
      startBeat: drumsClip().startBeat,
      durationBeats: 1_600,
      velocity: 80,
    }));
    const project = projectWithClipSelected(drumsClipId);
    const store = createInitialStore({
      ...project,
      tracks: project.tracks.map((track) =>
        track.kind === "midi" && track.id === "trk-drums"
          ? {
              ...track,
              clips: track.clips.map((clip) =>
                clip.id === drumsClipId ? { ...clip, durationBeats: 1_600, notes: chord } : clip,
              ),
            }
          : track,
      ),
    });
    const result = buildEditNotesResult({
      store,
      noteIds: chord.map(({ id }) => id),
      ops: [{ type: "arpeggiate", direction: "up", speed: "1/32", octaves: 1 }, { type: "delete" }],
    });
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/more than \d+ notes/) });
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
      chatToolDeps(store, dispatch),
    );
    expect(result.status).toBe("notes-edited");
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
      chatToolDeps(store, dispatch),
    );
    expect(result.ok).toBe(false);
    expect(dispatch).not.toHaveBeenCalled();
  });
});

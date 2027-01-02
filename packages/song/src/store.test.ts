import { barBeats } from "./time-signature";
import { MASTER_CHANNEL_ID } from "./mix-channels";
import { createPluginInsert, createTrackInsert } from "./track-inserts";
import { describe, expect, it } from "vitest";
import { TRACK_VOLUME_MAX_LINEAR } from "./track-volume";
import { DEMO_PROJECT } from "./demo";
import {
  createInitialStore,
  isProjectContentDirty,
  projectReducer,
} from "./store";
import {
  createEmptyMidiTrack,
  duplicateTrack,
  getActiveTake,
  projectPlaybackContentLoadKey,
  projectPlaybackMixLoadKey,
  resolveProject,
} from "./helpers";
import { DEFAULT_AUDIO_CLIP_FIELDS, type MidiClip, type MidiTrack, type ProjectPatch, type ProjectStore, type StoreAction } from "./types";
import { createDefaultTrackInserts } from "./track-inserts";
import { createDefaultTrackAutomation } from "./track-automation";

describe("projectReducer", () => {
  it("loads a project with clean history and no preview", () => {
    let state = createInitialStore();
    state = projectReducer(state, {
      type: "SET_TRACK_MUTE",
      trackIds: ["trk-drums"],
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

  it("renames the project without an edit, and keeps the name through undo and redo", () => {
    const mute = { type: "SET_TRACK_MUTE", trackIds: ["trk-drums"], mute: true } as const;
    const edited = projectReducer(createInitialStore(), mute);
    const renamed = projectReducer(edited, { type: "RENAME_PROJECT", name: "Night Song" });
    expect(renamed.committed.name).toBe("Night Song");
    expect(isProjectContentDirty(renamed, edited.contentRevision)).toBe(false);
    expect(projectReducer(renamed, { type: "RENAME_PROJECT", name: "Night Song" })).toBe(renamed);

    const undone = projectReducer(renamed, { type: "UNDO" });
    expect(undone.committed.name).toBe("Night Song");
    const again = projectReducer(undone, { type: "RENAME_PROJECT", name: "Dawn" });
    expect(projectReducer(again, { type: "REDO" }).committed.name).toBe("Dawn");
  });

  it("tracks mute, solo, volume, pan, and master volume immutably", () => {
    let state = createInitialStore();
    state = projectReducer(state, {
      type: "SET_TRACK_MUTE",
      trackIds: ["trk-drums"],
      mute: true,
    });
    const drums = state.committed.tracks.find((t) => t.id === "trk-drums");
    expect(drums?.mute).toBe(true);
    expect(DEMO_PROJECT.tracks.find((t) => t.id === "trk-drums")?.mute).toBe(false);

    state = projectReducer(state, {
      type: "SET_CHANNEL_SOLO",
      channelIds: ["trk-bass"],
      solo: true,
    });
    expect(state.committed.tracks.find((t) => t.id === "trk-bass")?.solo).toBe(true);
    expect(state.committed.tracks.find((t) => t.id === "trk-drums")?.solo).toBe(false);

    state = projectReducer(state, {
      type: "SET_TRACK_VOLUME",
      trackId: "trk-lead",
      volume: TRACK_VOLUME_MAX_LINEAR * 2,
    });
    expect(
      state.committed.tracks.find((t) => t.id === "trk-lead")?.volume,
    ).toBeCloseTo(TRACK_VOLUME_MAX_LINEAR, 12);

    state = projectReducer(state, {
      type: "SET_TRACK_PAN",
      trackId: "trk-lead",
      pan: -1.5,
    });
    expect(state.committed.tracks.find((t) => t.id === "trk-lead")?.pan).toBe(-1);

    state = projectReducer(state, {
      type: "SET_MASTER_VOLUME",
      volume: 1.5,
    });
    expect(state.committed.masterVolume).toBe(1);
  });

  it("updates midi track instrument id", () => {
    let state = createInitialStore();
    state = projectReducer(state, {
      type: "SET_TRACK_INSTRUMENT",
      trackId: "trk-bass",
      instrumentId: "piano",
    });
    const bass = state.committed.tracks.find((t) => t.id === "trk-bass");
    expect(bass?.kind).toBe("midi");
    if (bass?.kind === "midi") {
      expect(bass.instrumentId).toBe("piano");
    }
  });

  it("gives a track a plugin until it gets a built-in instrument, and keeps it in a copy", () => {
    const plugin = { name: "Serum", state: "c291bmQ=" };
    const bass = (store: ProjectStore) =>
      store.committed.tracks.find((track) => track.id === "trk-bass") as MidiTrack;
    const before = createInitialStore();
    const { instrumentId } = bass(before);
    const chosen = projectReducer(before, { type: "SET_TRACK_PLUGIN", trackId: "trk-bass", plugin });
    expect(bass(chosen)).toMatchObject({ plugin, instrumentId });
    expect(duplicateTrack(bass(chosen), { includeContent: false })).toMatchObject({ plugin });
    const back = projectReducer(chosen, {
      type: "SET_TRACK_INSTRUMENT",
      trackId: "trk-bass",
      instrumentId,
    });
    expect(bass(back).plugin).toBeUndefined();
  });

  it("keeps the user's own drum sounds when only the kit around them changes", () => {
    const samples = [{ name: "Own kick", assetPath: "assets/kick.wav", pitch: 36 }];
    const change = (instrumentId: "rock-kit" | "piano") => ({ type: "SET_TRACK_INSTRUMENT" as const, trackId: "trk-drums", instrumentId });
    const own = projectReducer(createInitialStore(), { type: "SET_TRACK_SAMPLES", trackId: "trk-drums", samples });
    const drums = (state: typeof own) => state.committed.tracks.find(({ id }) => id === "trk-drums");
    expect(drums(projectReducer(own, change("rock-kit")))).toMatchObject({ instrumentId: "rock-kit", samples });
    expect(drums(projectReducer(own, change("piano")))).not.toHaveProperty("samples");
  });

  it("ignores invalid instrument ids", () => {
    let state = createInitialStore();
    const before = state.committed.tracks.find((t) => t.id === "trk-bass");
    state = projectReducer(state, {
      type: "SET_TRACK_INSTRUMENT",
      trackId: "trk-bass",
      instrumentId: "not-an-instrument" as "piano",
    });
    const after = state.committed.tracks.find((t) => t.id === "trk-bass");
    expect(after).toEqual(before);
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

  it("hides commit-only section patches during preview and applies them atomically", () => {
    let state = createInitialStore({
      ...DEMO_PROJECT,
      sections: [],
    });
    const committedSectionCount = state.committed.sections.length;
    const clipPatch = {
      type: "addMidiClip" as const,
      trackId: "trk-drums",
      clip: {
        id: "clip-plan",
        trackId: "trk-drums",
        name: "Plan Clip",
        startBeat: 0,
        durationBeats: 16,
        locked: false,
        notes: [],
      },
    };
    const sectionPatch = {
      type: "addSection" as const,
      section: {
        id: "sec-plan",
        name: "Verse",
        startBar: 0,
        endBar: 8,
      },
    };

    state = projectReducer(state, {
      type: "START_PREVIEW",
      transaction: {
        takes: [
          {
            id: "take-plan",
            name: "Plan",
            patches: [clipPatch],
            commitOnlyPatches: [sectionPatch],
          },
        ],
        activeTakeId: "take-plan",
      },
    });

    expect(resolveProject(state).sections).toHaveLength(committedSectionCount);
    expect(state.committed.sections).toHaveLength(committedSectionCount);
    const previewClips =
      resolveProject(state).tracks.find((t) => t.id === "trk-drums" && t.kind === "midi")
        ?.clips.length ?? 0;
    expect(previewClips).toBe(2);

    state = projectReducer(state, { type: "REJECT_PREVIEW" });
    expect(state.committed.sections).toHaveLength(committedSectionCount);
    expect(
      state.committed.tracks.find((t) => t.id === "trk-drums" && t.kind === "midi")?.clips,
    ).toHaveLength(1);

    state = projectReducer(state, {
      type: "START_PREVIEW",
      transaction: {
        takes: [
          {
            id: "take-plan",
            name: "Plan",
            patches: [clipPatch],
            commitOnlyPatches: [sectionPatch],
          },
        ],
        activeTakeId: "take-plan",
      },
    });
    state = projectReducer(state, { type: "APPLY_PREVIEW" });
    expect(state.committed.sections).toHaveLength(committedSectionCount + 1);
    expect(state.committed.sections[0]).toMatchObject({
      name: "Verse",
      startBar: 0,
      endBar: 8,
    });
    expect(
      state.committed.tracks.find((t) => t.id === "trk-drums" && t.kind === "midi")?.clips,
    ).toHaveLength(2);

    state = projectReducer(state, { type: "UNDO" });
    expect(state.committed.sections).toHaveLength(committedSectionCount);
    expect(
      state.committed.tracks.find((t) => t.id === "trk-drums" && t.kind === "midi")?.clips,
    ).toHaveLength(1);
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

  it("adds no undo step, and keeps redo, when an edit changes nothing", () => {
    const { id: trackId, volume } = DEMO_PROJECT.tracks[0]!;
    const quieter = { type: "SET_TRACK_VOLUME", trackId, volume: 0.25 } as const;
    const state = projectReducer(projectReducer(createInitialStore(), quieter), { type: "UNDO" });
    expect(state.past).toHaveLength(0);
    expect(state.future).toHaveLength(1);

    expect(projectReducer(state, { ...quieter, volume })).toBe(state);
    expect(
      projectReducer(state, {
        type: "COMMIT_PATCHES",
        patches: [{ type: "setTrackMute", trackId, mute: DEMO_PROJECT.tracks[0]!.mute }],
      }),
    ).toBe(state);
  });

  it("keeps playback content load key stable for live mix and audibility changes", () => {
    let state = createInitialStore();
    const before = projectPlaybackContentLoadKey(state);

    state = projectReducer(state, {
      type: "SET_TRACK_VOLUME",
      trackId: "trk-drums",
      volume: 0.25,
    });
    state = projectReducer(state, {
      type: "SET_TRACK_PAN",
      trackId: "trk-drums",
      pan: 0.5,
    });
    state = projectReducer(state, {
      type: "SET_MASTER_VOLUME",
      volume: 0.5,
    });

    expect(projectPlaybackContentLoadKey(state)).toBe(before);

    state = projectReducer(state, {
      type: "SET_TRACK_MUTE",
      trackIds: ["trk-drums"],
      mute: true,
    });
    state = projectReducer(state, {
      type: "SET_CHANNEL_SOLO",
      channelIds: ["trk-bass"],
      solo: true,
    });
    expect(projectPlaybackContentLoadKey(state)).toBe(before);
  });

  it("keeps playback content load key stable for selection-only changes", () => {
    let state = createInitialStore();
    const before = projectPlaybackContentLoadKey(state);

    state = projectReducer(state, {
      type: "SET_SELECTION",
      selection: {
        ...state.committed.selection,
        trackIds: ["trk-drums"],
        clipIds: ["clip-drums-drop1"],
        noteIds: ["n-k1"],
        barRange: { startBar: 4, endBar: 8 },
      },
    });

    expect(projectPlaybackContentLoadKey(state)).toBe(before);
    expect(state.contentRevision).toBe(0);
  });

  it("keeps everything that an edit does not change, also in the undo step", () => {
    const before = createInitialStore();
    const after = projectReducer(before, { type: "SET_TRACK_VOLUME", trackId: "trk-drums", volume: 0.25 });

    expect(after.past.at(-1)!.project).toBe(before.committed);
    const changed = after.committed.tracks.filter((track, index) => track !== before.committed.tracks[index]);
    expect(changed.map(({ id }) => id)).toEqual(["trk-drums"]);
  });

  it("splits playback content and mix load keys", () => {
    let state = createInitialStore();
    const initialContentKey = projectPlaybackContentLoadKey(state);
    const initialMixKey = projectPlaybackMixLoadKey(state);

    state = projectReducer(state, {
      type: "SET_TRACK_VOLUME",
      trackId: "trk-drums",
      volume: 0.25,
    });
    expect(projectPlaybackMixLoadKey(state)).not.toBe(initialMixKey);
    expect(projectPlaybackContentLoadKey(state)).toBe(initialContentKey);

    state = projectReducer(state, {
      type: "SET_TEMPO",
      tempo: 140,
    });
    expect(projectPlaybackContentLoadKey(state)).not.toBe(initialContentKey);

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
    const afterPreviewContentKey = projectPlaybackContentLoadKey(state);
    expect(afterPreviewContentKey).not.toBe(projectPlaybackContentLoadKey(createInitialStore()));

    state = projectReducer(state, {
      type: "START_PREVIEW",
      transaction: { takes: state.preview!.takes, activeTakeId: "b" },
    });
    expect(projectPlaybackContentLoadKey(state)).not.toBe(afterPreviewContentKey);
  });

  it("keeps generated music when a section was added in its bars meanwhile", () => {
    let state = createInitialStore({ ...DEMO_PROJECT, sections: [], lengthBars: 4 });
    const section = (id: string, startBar: number, endBar: number) => ({
      type: "addSection" as const,
      section: { id, name: id, startBar, endBar },
    });
    state = projectReducer(state, {
      type: "START_PREVIEW",
      transaction: {
        takes: [
          {
            id: "plan",
            name: "Plan",
            patches: [
              { type: "extendProject", lengthBars: 12 },
              { type: "addMidiClip", trackId: "trk-drums", clip: previewMidiClip("clip-plan") },
            ],
            commitOnlyPatches: [section("Verse", 0, 4), section("Chorus", 8, 12)],
          },
        ],
        activeTakeId: "plan",
      },
    });
    state = projectReducer(state, {
      type: "ADD_SECTION",
      section: { id: "mine", name: "Mine", startBar: 0, endBar: 4 },
    });

    state = projectReducer(state, { type: "APPLY_PREVIEW" });

    expect(state.preview).toBeNull();
    expect(state.committed.sections.map(({ name }) => name)).toEqual(["Mine", "Chorus"]);
    const drums = state.committed.tracks.find(({ id }) => id === "trk-drums");
    expect(drums?.clips.map(({ id }) => id)).toContain("clip-plan");
  });

  it("merges preview transactions onto the active take atomically", () => {
    let state = createInitialStore();
    state = projectReducer(state, {
      type: "START_PREVIEW",
      transaction: {
        takes: [
          {
            id: "take-1",
            name: "First",
            patches: [{ type: "addMidiClip", trackId: "trk-drums", clip: previewMidiClip("clip-1") }],
            commitOnlyPatches: [
              {
                type: "addSection",
                section: { id: "sec-1", name: "Verse", startBar: 0, endBar: 8 },
              },
            ],
          },
        ],
        activeTakeId: "take-1",
      },
    });

    state = projectReducer(state, {
      type: "MERGE_PREVIEW",
      transaction: {
        takes: [
          {
            id: "take-2",
            name: "Second",
            patches: [{ type: "addMidiClip", trackId: "trk-drums", clip: previewMidiClip("clip-2") }],
            commitOnlyPatches: [
              {
                type: "addSection",
                section: { id: "sec-2", name: "Chorus", startBar: 8, endBar: 16 },
              },
            ],
          },
        ],
        activeTakeId: "take-2",
      },
    });

    const activeTake = getActiveTake(state);
    expect(activeTake?.patches).toHaveLength(2);
    expect(activeTake?.commitOnlyPatches).toHaveLength(2);
    expect(activeTake?.id).toBe("take-2");
  });

  it("starts preview from MERGE_PREVIEW when no preview is active", () => {
    let state = createInitialStore();
    state = projectReducer(state, {
      type: "MERGE_PREVIEW",
      transaction: {
        takes: [{ id: "take-1", name: "Only", patches: [] }],
        activeTakeId: "take-1",
      },
    });
    expect(state.preview?.activeTakeId).toBe("take-1");
  });

  it("adds midi and audio tracks with clips", () => {
    let state = createInitialStore();
    const midiTrack = {
      id: "trk-new-midi",
      name: "New MIDI",
      kind: "midi" as const,
      instrumentId: "basic-synth" as const,
      mute: false,
      solo: false,
      volume: 0.8,
      pan: 0,
      locked: false,
      inserts: createDefaultTrackInserts(),
      automation: createDefaultTrackAutomation(),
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
      pan: 0,
      locked: false,
      inserts: createDefaultTrackInserts(),
      automation: createDefaultTrackAutomation(),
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
      ...DEFAULT_AUDIO_CLIP_FIELDS,
    };
    state = projectReducer(state, {
      type: "COMMIT_PATCHES",
      patches: [{ type: "addAudioClip", trackId: "trk-new-audio", clip }],
    });
    const audio = state.committed.tracks.find((t) => t.id === "trk-new-audio");
    expect(audio?.kind).toBe("audio");
    if (audio?.kind === "audio") {
      expect(audio.clips).toHaveLength(1);
    }
    expect(state.past.length).toBeGreaterThan(0);
  });

  it("inserts a track directly under afterTrackId", () => {
    let state = createInitialStore();
    const afterId = state.committed.tracks[0]?.id;
    expect(afterId).toBeTruthy();
    state = projectReducer(state, {
      type: "ADD_MIDI_TRACK",
      afterTrackId: afterId,
      track: {
        id: "trk-inserted",
        name: "Inserted",
        kind: "midi",
        instrumentId: "basic-synth",
        mute: false,
        solo: false,
        volume: 0.8,
        pan: 0,
        locked: false,
        inserts: createDefaultTrackInserts(),
        automation: createDefaultTrackAutomation(),
        clips: [],
      },
    });
    const ids = state.committed.tracks.map((track) => track.id);
    expect(ids[ids.indexOf(afterId!) + 1]).toBe("trk-inserted");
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

  it("removes track content, cleans selection, and keeps what the chat staged", () => {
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

    state = projectReducer(state, { type: "REMOVE_TRACKS", trackIds: ["trk-lead"] });
    expect(state.preview).not.toBeNull();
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
    state = projectReducer(state, { type: "REMOVE_TRACKS", trackIds: ["trk-arp"] });
    expect(state.committed.tracks).toHaveLength(4);

    state = projectReducer(state, { type: "UNDO" });
    expect(state.committed.tracks).toHaveLength(5);
    expect(state.committed.tracks.find((t) => t.id === "trk-arp")).toBeDefined();
    expect(state.committed.selection.trackIds).toEqual(["trk-arp"]);
  });

  it("removes multiple tracks in one action and restores them with a single undo", () => {
    let state = createInitialStore();
    const totalTracks = state.committed.tracks.length;
    state = projectReducer(state, {
      type: "SET_SELECTION",
      selection: {
        ...state.committed.selection,
        trackIds: ["trk-lead", "trk-drums"],
        clipIds: [],
        noteIds: [],
      },
    });

    state = projectReducer(state, {
      type: "REMOVE_TRACKS",
      trackIds: ["trk-lead", "trk-drums"],
    });
    expect(state.committed.tracks).toHaveLength(totalTracks - 2);
    expect(state.committed.selection.trackIds).toEqual([]);

    state = projectReducer(state, { type: "UNDO" });
    expect(state.committed.tracks).toHaveLength(totalTracks);
    expect(state.committed.selection.trackIds).toEqual([
      "trk-lead",
      "trk-drums",
    ]);
  });

  it("ignores REMOVE_TRACKS when no ids match", () => {
    const state = createInitialStore();
    const next = projectReducer(state, {
      type: "REMOVE_TRACKS",
      trackIds: ["missing-track"],
    });
    expect(next).toBe(state);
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

    state = projectReducer(state, { type: "REMOVE_TRACKS", trackIds: ["trk-lead"] });

    expect(state.preview).not.toBeNull();
    expect(resolveProject(state).tracks.some(({ id }) => id === "trk-lead")).toBe(false);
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

  it("adds sections with undo support and rejects invalid additions", () => {
    const emptySectionsProject = {
      ...DEMO_PROJECT,
      sections: [],
      selection: {
        trackIds: [],
        clipIds: [],
        noteIds: [],
        barRange: null,
      },
    };
    let state = createInitialStore(emptySectionsProject);
    const pastLen = state.past.length;

    state = projectReducer(state, {
      type: "ADD_SECTION",
      section: {
        id: "section-first",
        name: "  Section 1  ",
        startBar: 0,
        endBar: 48,
        color: "#0000ff",
      },
    });

    expect(state.committed.sections).toEqual([
      {
        id: "section-first",
        name: "Section 1",
        startBar: 0,
        endBar: 48,
        color: "#0000ff",
      },
    ]);
    expect(state.past).toHaveLength(pastLen + 1);

    state = projectReducer(state, { type: "UNDO" });
    expect(state.committed.sections).toEqual([]);

    state = projectReducer(state, {
      type: "ADD_SECTION",
      section: {
        id: "section-first",
        name: "   ",
        startBar: 0,
        endBar: 48,
      },
    });
    expect(state.committed.sections).toEqual([]);

    state = createInitialStore();
    const sectionCount = state.committed.sections.length;
    state = projectReducer(state, {
      type: "ADD_SECTION",
      section: {
        id: "section-overlap",
        name: "Overlap",
        startBar: 4,
        endBar: 12,
      },
    });
    expect(state.committed.sections).toHaveLength(sectionCount);

    state = projectReducer(state, {
      type: "ADD_SECTION",
      section: {
        id: "sec-drop1",
        name: "Duplicate",
        startBar: 40,
        endBar: 48,
      },
    });
    expect(state.committed.sections).toHaveLength(DEMO_PROJECT.sections.length);
    expect(
      state.committed.sections.find((section) => section.id === "sec-drop1")?.name,
    ).toBe("Drop");
  });

  it("splits sections with undo support and selects the new section", () => {
    let state = createInitialStore();
    state = projectReducer(state, {
      type: "SPLIT_SECTION",
      sectionId: "sec-drop1",
      bar: 12,
      newSection: { id: "section-build", name: "  Build  ", color: "#66c800" },
    });

    expect(state.committed.sections.map((section) => [section.id, section.startBar, section.endBar]))
      .toContainEqual(["sec-drop1", 8, 12]);
    expect(state.committed.sections.map((section) => [section.id, section.startBar, section.endBar]))
      .toContainEqual(["section-build", 12, 24]);
    expect(state.committed.sections.find((section) => section.id === "section-build")?.name)
      .toBe("Build");
    expect(state.committed.selection.barRange).toEqual({ startBar: 12, endBar: 24 });

    state = projectReducer(state, { type: "UNDO" });
    expect(state.committed.sections.some((section) => section.id === "section-build"))
      .toBe(false);
    expect(state.committed.sections.find((section) => section.id === "sec-drop1")?.endBar)
      .toBe(24);
  });

  it("reorders tracks with undo support and keeps clips on the moved track", () => {
    let state = createInitialStore();
    const pastLen = state.past.length;
    const drumsClips = state.committed.tracks.find((track) => track.id === "trk-drums")?.clips;
    state = projectReducer(state, {
      type: "REORDER_TRACKS",
      trackId: "trk-drums",
      toIndex: 2,
    });
    expect(state.committed.tracks.map((track) => track.id)).toEqual([
      DEMO_PROJECT.tracks[1]!.id,
      DEMO_PROJECT.tracks[2]!.id,
      "trk-drums",
      ...DEMO_PROJECT.tracks.slice(3).map((track) => track.id),
    ]);
    expect(state.committed.tracks[2]?.clips).toEqual(drumsClips);
    expect(state.past).toHaveLength(pastLen + 1);
    state = projectReducer(state, { type: "UNDO" });
    expect(state.committed.tracks.map((track) => track.id)).toEqual(
      DEMO_PROJECT.tracks.map((track) => track.id),
    );
  });

  it("renames and recolors sections without affecting ranges", () => {
    let state = createInitialStore();
    state = projectReducer(state, {
      type: "UPDATE_SECTION",
      sectionId: "sec-drop1",
      name: "Main Drop",
      color: "#fc401f",
    });

    const section = state.committed.sections.find((candidate) => candidate.id === "sec-drop1");
    expect(section).toMatchObject({
      name: "Main Drop",
      color: "#fc401f",
      startBar: 8,
      endBar: 24,
    });
    expect(state.past).toHaveLength(1);
  });

  it("no-ops invalid or unchanged section updates without history", () => {
    let state = createInitialStore();
    const pastLen = state.past.length;

    state = projectReducer(state, {
      type: "UPDATE_SECTION",
      sectionId: "sec-drop1",
      name: "   ",
    });
    state = projectReducer(state, {
      type: "UPDATE_SECTION",
      sectionId: "sec-drop1",
      name: "Drop",
      startBar: 8,
      endBar: 24,
    });
    state = projectReducer(state, {
      type: "SPLIT_SECTION",
      sectionId: "sec-drop1",
      bar: 8,
      newSection: { id: "section-invalid", name: "Invalid" },
    });

    expect(state.past).toHaveLength(pastLen);
  });

  it("updates selected section ranges when resized", () => {
    let state = createInitialStore();
    state = projectReducer(state, {
      type: "SET_SELECTION",
      selection: {
        ...state.committed.selection,
        barRange: { startBar: 8, endBar: 24 },
      },
    });

    state = projectReducer(state, {
      type: "UPDATE_SECTION",
      sectionId: "sec-drop1",
      endBar: 20,
    });

    expect(state.committed.sections.find((section) => section.id === "sec-drop1")?.endBar)
      .toBe(20);
    expect(state.committed.selection.barRange).toEqual({ startBar: 8, endBar: 20 });
  });

  it("clamps section updates to non-overlapping ranges", () => {
    let state = createInitialStore();
    state = projectReducer(state, {
      type: "UPDATE_SECTION",
      sectionId: "sec-drop1",
      startBar: 0,
      endBar: 32,
    });

    expect(state.committed.sections.find((section) => section.id === "sec-drop1"))
      .toMatchObject({ startBar: 8, endBar: 24 });
  });

  it("removes selected sections and restores them on undo", () => {
    let state = createInitialStore();
    state = projectReducer(state, {
      type: "SET_SELECTION",
      selection: {
        ...state.committed.selection,
        barRange: { startBar: 24, endBar: 32 },
      },
    });

    state = projectReducer(state, { type: "REMOVE_SECTION", sectionId: "sec-break" });
    expect(state.committed.sections.some((section) => section.id === "sec-break"))
      .toBe(false);
    expect(state.committed.selection.barRange).toBeNull();

    state = projectReducer(state, { type: "UNDO" });
    expect(state.committed.sections.some((section) => section.id === "sec-break"))
      .toBe(true);
    expect(state.committed.selection.barRange).toEqual({ startBar: 24, endBar: 32 });
  });

  it("replaces MIDI and audio clips with undo support", () => {
    let state = createInitialStore();
    const midiTrack = state.committed.tracks.find(
      (track) => track.id === "trk-drums" && track.kind === "midi",
    );
    expect(midiTrack?.kind).toBe("midi");
    if (midiTrack?.kind !== "midi") return;
    const midiClip = midiTrack.clips[0];
    const movedMidiClip = {
      ...midiClip,
      startBeat: midiClip.startBeat + 4,
      notes: midiClip.notes.map((note) => ({ ...note, startBeat: note.startBeat + 4 })),
    };

    state = projectReducer(state, {
      type: "COMMIT_PATCHES",
      patches: [
        {
          type: "replaceMidiClip",
          trackId: midiTrack.id,
          clipId: midiClip.id,
          clip: movedMidiClip,
        },
      ],
    });
    expect(
      state.committed.tracks
        .find((track) => track.id === midiTrack.id && track.kind === "midi")
        ?.clips[0].startBeat,
    ).toBe(midiClip.startBeat + 4);

    state = projectReducer(state, { type: "UNDO" });
    expect(
      state.committed.tracks
        .find((track) => track.id === midiTrack.id && track.kind === "midi")
        ?.clips[0].startBeat,
    ).toBe(midiClip.startBeat);

    const audioTrack = {
      id: "trk-audio-replace",
      name: "Audio",
      kind: "audio" as const,
      mute: false,
      solo: false,
      volume: 0.8,
      pan: 0,
      locked: false,
      inserts: createDefaultTrackInserts(),
      automation: createDefaultTrackAutomation(),
      clips: [
        {
          id: "clip-audio-replace",
          trackId: "trk-audio-replace",
          name: "Audio Clip",
          startBeat: 0,
          durationBeats: 4,
          assetPath: "assets/audio/hook.wav",
          locked: false,
          ...DEFAULT_AUDIO_CLIP_FIELDS,
        },
      ],
    };
    state = projectReducer(state, { type: "ADD_AUDIO_TRACK", track: audioTrack });
    state = projectReducer(state, {
      type: "COMMIT_PATCHES",
      patches: [
        {
          type: "replaceAudioClip",
          trackId: audioTrack.id,
          clipId: audioTrack.clips[0].id,
          clip: { ...audioTrack.clips[0], startBeat: 8 },
        },
      ],
    });

    const replacedAudio = state.committed.tracks.find(
      (track) => track.id === audioTrack.id && track.kind === "audio",
    );
    expect(replacedAudio?.kind).toBe("audio");
    if (replacedAudio?.kind !== "audio") return;
    expect(replacedAudio.clips[0].startBeat).toBe(8);
  });
});

describe("selected notes that an edit takes out", () => {
  const clip: MidiClip = {
    id: "beat",
    trackId: "drums",
    name: "Beat",
    startBeat: 0,
    durationBeats: 4,
    locked: false,
    notes: ["kept", "gone"].map((id) => ({ id, pitch: 36, startBeat: 0, durationBeats: 1, velocity: 90 })),
  };
  const notes = clip.notes.slice(0, 1);
  const track: MidiTrack = { ...createEmptyMidiTrack("Drums"), id: "drums", clips: [clip] };
  const selection = { trackIds: ["drums"], clipIds: ["beat"], noteIds: ["kept", "gone"], barRange: null };
  const store = createInitialStore({ ...DEMO_PROJECT, tracks: [track], selection });

  it.each<[string, ProjectPatch]>([
    ["new notes", { type: "setMidiClipNotes", trackId: "drums", clipId: "beat", notes }],
    ["a clip in its place", { type: "replaceMidiClip", trackId: "drums", clipId: "beat", clip: { ...clip, notes } }],
  ])("are no longer selected after %s, from a person or the chat", (_, patch) => {
    const edited = projectReducer(store, { type: "COMMIT_PATCHES", patches: [patch] });
    expect(edited.committed.selection).toEqual({ ...selection, noteIds: ["kept"] });
    expect(projectReducer(edited, { type: "UNDO" }).committed.selection).toEqual(selection);

    const staged = projectReducer(store, {
      type: "START_PREVIEW",
      transaction: { takes: [{ id: "take", name: "Take", patches: [patch] }], activeTakeId: "take" },
    });
    expect(projectReducer(staged, { type: "APPLY_PREVIEW" }).committed.selection.noteIds).toEqual(["kept"]);
  });
});

describe("project settings", () => {
  it("updates tempo with clamping, no-ops when unchanged, and supports undo", () => {
    let state = createInitialStore();
    const originalTempo = state.committed.tempo;
    expect(originalTempo).toBe(128);

    state = projectReducer(state, { type: "SET_TEMPO", tempo: 140 });
    expect(state.committed.tempo).toBe(140);
    expect(state.past).toHaveLength(1);

    state = projectReducer(state, { type: "SET_TEMPO", tempo: 140 });
    expect(state.past).toHaveLength(1);

    state = projectReducer(state, { type: "SET_TEMPO", tempo: 10 });
    expect(state.committed.tempo).toBe(20);

    state = projectReducer(state, { type: "SET_TEMPO", tempo: 500 });
    expect(state.committed.tempo).toBe(300);

    state = projectReducer(state, { type: "UNDO" });
    expect(state.committed.tempo).toBe(20);
    state = projectReducer(state, { type: "UNDO" });
    expect(state.committed.tempo).toBe(140);
    state = projectReducer(state, { type: "UNDO" });
    expect(state.committed.tempo).toBe(originalTempo);
  });

  it("ignores invalid tempo values", () => {
    let state = createInitialStore();
    const pastLen = state.past.length;
    const originalTempo = state.committed.tempo;

    state = projectReducer(state, { type: "SET_TEMPO", tempo: Number.NaN });
    expect(state.committed.tempo).toBe(originalTempo);
    expect(state.past).toHaveLength(pastLen);

    state = projectReducer(state, { type: "SET_TEMPO", tempo: Number.POSITIVE_INFINITY });
    expect(state.committed.tempo).toBe(originalTempo);
    expect(state.past).toHaveLength(pastLen);
  });

  it("updates key with undo support", () => {
    let state = createInitialStore();
    expect(state.committed.key).toBe("A");

    state = projectReducer(state, { type: "SET_KEY", key: "D" });
    expect(state.committed.key).toBe("D");
    expect(state.past).toHaveLength(1);

    state = projectReducer(state, { type: "UNDO" });
    expect(state.committed.key).toBe("A");
  });

  it("moves the music to a key in one undo step, and ignores the key it is in", () => {
    const state = createInitialStore();
    const pitchOf = ({ committed }: typeof state) => {
      const track = committed.tracks.find(({ id }) => id === "trk-chords");
      return track?.kind === "midi" ? track.clips[0]!.notes[0]!.pitch : null;
    };
    const { key, scale } = state.committed;
    expect(projectReducer(state, { type: "MOVE_TO_KEY", key, scale })).toBe(state);

    const moved = projectReducer(state, { type: "MOVE_TO_KEY", key: "B", scale });
    expect(moved.committed.key).toBe("B");
    expect(pitchOf(moved)).toBe(pitchOf(state)! + 2);
    expect(projectReducer(moved, { type: "UNDO" }).committed).toEqual(state.committed);
  });

  it("updates scale with undo support", () => {
    let state = createInitialStore();
    expect(state.committed.scale).toBe("naturalMinor");

    state = projectReducer(state, { type: "SET_SCALE", scale: "dorian" });
    expect(state.committed.scale).toBe("dorian");
    expect(state.past).toHaveLength(1);

    state = projectReducer(state, { type: "UNDO" });
    expect(state.committed.scale).toBe("naturalMinor");
  });

  it("updates lengthBars with clamping and undo support", () => {
    let state = createInitialStore();
    expect(state.committed.lengthBars).toBe(48);

    state = projectReducer(state, { type: "SET_LENGTH_BARS", lengthBars: 64 });
    expect(state.committed.lengthBars).toBe(64);
    expect(state.past).toHaveLength(1);

    state = projectReducer(state, { type: "SET_LENGTH_BARS", lengthBars: 0 });
    expect(state.committed.lengthBars).toBe(1);

    state = projectReducer(state, { type: "SET_LENGTH_BARS", lengthBars: 20_000 });
    expect(state.committed.lengthBars).toBe(10_000);

    state = projectReducer(state, { type: "SET_LENGTH_BARS", lengthBars: 32.6 });
    expect(state.committed.lengthBars).toBe(33);

    state = projectReducer(state, { type: "UNDO" });
    expect(state.committed.lengthBars).toBe(10_000);
    state = projectReducer(state, { type: "UNDO" });
    expect(state.committed.lengthBars).toBe(1);
    state = projectReducer(state, { type: "UNDO" });
    expect(state.committed.lengthBars).toBe(64);
    state = projectReducer(state, { type: "UNDO" });
    expect(state.committed.lengthBars).toBe(48);
  });
});

describe("content revision dirty tracking", () => {
  it("starts clean at revision 0", () => {
    const state = createInitialStore();
    expect(state.contentRevision).toBe(0);
    expect(isProjectContentDirty(state, 0)).toBe(false);
  });

  it("bumps revision on content edits but not selection-only changes", () => {
    let state = createInitialStore();
    const savedRevision = 0;

    state = projectReducer(state, {
      type: "SET_SELECTION",
      selection: {
        ...state.committed.selection,
        trackIds: ["trk-drums"],
        clipIds: ["clip-drums-drop1"],
      },
    });
    expect(state.contentRevision).toBe(0);
    expect(isProjectContentDirty(state, savedRevision)).toBe(false);

    state = projectReducer(state, {
      type: "SET_TRACK_MUTE",
      trackIds: ["trk-drums"],
      mute: true,
    });
    expect(state.contentRevision).toBe(1);
    expect(isProjectContentDirty(state, savedRevision)).toBe(true);
  });

  it("restores saved revision on undo and marks dirty again on redo", () => {
    let state = createInitialStore();
    const savedRevision = 0;

    state = projectReducer(state, {
      type: "SET_TRACK_VOLUME",
      trackId: "trk-drums",
      volume: 0.5,
    });
    expect(isProjectContentDirty(state, savedRevision)).toBe(true);

    state = projectReducer(state, { type: "UNDO" });
    expect(state.contentRevision).toBe(0);
    expect(isProjectContentDirty(state, savedRevision)).toBe(false);

    state = projectReducer(state, { type: "REDO" });
    expect(state.contentRevision).toBe(1);
    expect(isProjectContentDirty(state, savedRevision)).toBe(true);
  });

  it("treats active preview as dirty without bumping content revision", () => {
    let state = createInitialStore();
    state = projectReducer(state, {
      type: "START_PREVIEW",
      transaction: {
        takes: [{ id: "t1", name: "Take", patches: [] }],
        activeTakeId: "t1",
      },
    });
    expect(state.contentRevision).toBe(0);
    expect(isProjectContentDirty(state, 0)).toBe(true);

    state = projectReducer(state, { type: "REJECT_PREVIEW" });
    expect(isProjectContentDirty(state, 0)).toBe(false);
  });

  it("resets revision on load project", () => {
    let state = createInitialStore();
    state = projectReducer(state, {
      type: "SET_TRACK_MUTE",
      trackIds: ["trk-drums"],
      mute: true,
    });
    expect(state.contentRevision).toBe(1);

    state = projectReducer(state, {
      type: "LOAD_PROJECT",
      project: { ...DEMO_PROJECT, name: "Reloaded" },
    });
    expect(state.contentRevision).toBe(0);
    expect(isProjectContentDirty(state, 0)).toBe(false);
  });

  it("marks recovered projects dirty until saved revision catches up", () => {
    const state = createInitialStore();
    expect(isProjectContentDirty(state, -1)).toBe(true);
    expect(isProjectContentDirty(state, 0)).toBe(false);
  });

  it("sets a track's devices with undo and redo", () => {
    const inserts = [createTrackInsert("eq")];
    const current = () => state.committed.tracks.find((t) => t.id === "trk-drums")!.inserts;
    let state = projectReducer(createInitialStore(), {
      type: "SET_CHANNEL_INSERTS",
      channelId: "trk-drums",
      inserts,
    });
    expect(current()).toEqual(inserts);
    state = projectReducer(state, { type: "UNDO" });
    expect(current()).toEqual([]);
    state = projectReducer(state, { type: "REDO" });
    expect(current()).toEqual(inserts);
  });

  it("keeps what is set in a plugin's window, with undo", () => {
    const inserts = [createTrackInsert("eq"), createPluginInsert("Kickstart", "pump")];
    const channelId = MASTER_CHANNEL_ID;
    const current = () => state.committed.masterInserts;
    let state = projectReducer(createInitialStore(), { type: "SET_CHANNEL_INSERTS", channelId, inserts });
    state = projectReducer(state, {
      type: "SET_INSERT_PLUGIN_STATE",
      channelId,
      insertId: "pump",
      state: "bmV3",
    });
    expect(current()).toEqual([inserts[0], { ...inserts[1], state: "bmV3" }]);
    state = projectReducer(state, { type: "UNDO" });
    expect(current()).toEqual(inserts);
    const before = state;
    // The window can report once more after its device is gone.
    state = projectReducer(state, {
      type: "SET_INSERT_PLUGIN_STATE",
      channelId,
      insertId: "gone",
      state: "bmV3",
    });
    expect(state).toBe(before);
  });

  it("moves knobs of plugins with curves, until the plugin is another one", () => {
    const cutoff = { id: 7, name: "Cutoff", value: 0.25 };
    const duck = createPluginInsert("Kickstart", "duck");
    const channelId = "trk-bass";
    let state = createInitialStore();
    const dispatch = (action: StoreAction) => void (state = projectReducer(state, action));
    const bass = () => state.committed.tracks.find(({ id }) => id === channelId) as MidiTrack;
    const curves = () => bass().automation.map(({ target }) => target);
    dispatch({ type: "SET_TRACK_PLUGIN", trackId: channelId, plugin: { name: "Serum" } });
    dispatch({ type: "SET_CHANNEL_INSERTS", channelId, inserts: [duck] });
    for (const [insertId, target] of [[undefined, "knob:7:"], ["duck", "knob:7:duck"]] as const) {
      dispatch({ type: "ADD_PLUGIN_KNOB", channelId, insertId, knob: cutoff });
      dispatch({ type: "UPSERT_TRACK_AUTOMATION_POINT", channelId, target, point: { beat: 0, value: 1 } });
    }
    expect(curves()).toEqual(["knob:7:", "knob:7:duck"]);
    const before = state;
    dispatch({ type: "ADD_PLUGIN_KNOB", channelId, knob: cutoff });
    expect(state).toBe(before);

    // What someone turns in the windows is where the knobs are without a curve.
    const values = [{ id: 7, value: 0.75 }, { id: 8, value: 1 }];
    dispatch({ type: "SET_TRACK_PLUGIN", trackId: channelId, plugin: { name: "Serum", state: "bmV3" }, values });
    dispatch({ type: "SET_INSERT_PLUGIN_STATE", channelId, insertId: "duck", state: "bmV3", values });
    const knobs = [{ ...cutoff, value: 0.75 }];
    expect(bass().plugin).toEqual({ name: "Serum", state: "bmV3", knobs });
    expect(bass().inserts).toEqual([{ ...duck, state: "bmV3", knobs }]);

    for (const insertId of [undefined, "duck"]) dispatch({ type: "REMOVE_PLUGIN_KNOB", channelId, insertId, knobId: 7 });
    expect(curves()).toEqual([]);
    expect([bass().plugin!.knobs, bass().inserts[0]]).toMatchObject([[], { knobs: [] }]);
    dispatch({ type: "UNDO" });
    dispatch({ type: "UNDO" });

    dispatch({ type: "SET_TRACK_PLUGIN", trackId: channelId, plugin: { name: "Other" } });
    expect(curves()).toEqual(["knob:7:duck"]);
    dispatch({ type: "UNDO" });
    expect(curves()).toEqual(["knob:7:", "knob:7:duck"]);
  });

  it("removes a device's curves with it, and brings them back with undo", () => {
    const inserts = [createTrackInsert("filter", "filter")];
    const automation = () =>
      state.committed.tracks.find((t) => t.id === "trk-drums")!.automation.map(({ target }) => target);
    const target = "insert:filter:highCutHz:filter";
    let state = createInitialStore();
    state = projectReducer(state, { type: "SET_CHANNEL_INSERTS", channelId: "trk-drums", inserts });
    for (const to of ["track.volume", target] as const) {
      state = projectReducer(state, {
        type: "UPSERT_TRACK_AUTOMATION_POINT",
        channelId: "trk-drums",
        target: to,
        point: { beat: 0, value: 1 },
      });
    }
    expect(automation()).toEqual(["track.volume", target]);
    state = projectReducer(state, {
      type: "SET_CHANNEL_INSERTS",
      channelId: "trk-drums",
      inserts: [],
    });
    expect(automation()).toEqual(["track.volume"]);
    state = projectReducer(state, { type: "UNDO" });
    expect(automation()).toEqual(["track.volume", target]);
  });

  it("sets the devices on the whole mix with undo", () => {
    const inserts = [createTrackInsert("reverb")];
    let state = projectReducer(createInitialStore(), {
      type: "SET_CHANNEL_INSERTS",
      channelId: MASTER_CHANNEL_ID,
      inserts,
    });
    expect(state.committed.masterInserts).toEqual(inserts);
    state = projectReducer(state, { type: "UNDO" });
    expect(state.committed.masterInserts).toEqual([]);
  });

  it("closes the mix when a track is selected", () => {
    const select = (trackIds: string[]) =>
      projectReducer(createInitialStore(), {
        type: "SET_SELECTION",
        selection: { trackIds, clipIds: [], noteIds: [], barRange: null, channelId: MASTER_CHANNEL_ID },
      }).committed.selection;
    expect(select([]).channelId).toBe(MASTER_CHANNEL_ID);
    expect(select(["trk-drums"])).not.toHaveProperty("channelId");
  });

  it("ignores device edits that change nothing, or are on a missing or locked track", () => {
    const inserts = [createTrackInsert("compressor")];
    const state = createInitialStore({
      ...DEMO_PROJECT,
      tracks: DEMO_PROJECT.tracks.map((track) =>
        track.id === "trk-drums" ? { ...track, locked: true } : { ...track, inserts },
      ),
    });
    const set = (trackId: string, next: typeof inserts) =>
      projectReducer(state, { type: "SET_CHANNEL_INSERTS", channelId: trackId, inserts: next });
    expect(set("trk-drums", inserts)).toBe(state);
    expect(set("missing-track", [])).toBe(state);
    expect(set("trk-bass", [{ ...inserts[0]! }])).toBe(state);
    expect(set("trk-bass", [])).not.toBe(state);
  });
});

describe("track automation store actions", () => {
  it("upserts, moves, deletes, toggles, and clears automation with undo/redo", () => {
    let state = createInitialStore();
    const revisionBefore = state.contentRevision;

    state = projectReducer(state, {
      type: "UPSERT_TRACK_AUTOMATION_POINT",
      channelId: "trk-drums",
      target: "track.volume",
      point: { id: "ap-1", beat: 2, value: 0.6 },
    });
    expect(state.contentRevision).toBe(revisionBefore + 1);
    expect(state.committed.tracks[0]?.automation[0]?.points[0]?.value).toBe(0.6);

    state = projectReducer(state, {
      type: "MOVE_TRACK_AUTOMATION_POINTS",
      channelId: "trk-drums",
      target: "track.volume",
      moves: [{ pointId: "ap-1", beat: 8 }],
    });
    expect(state.committed.tracks[0]?.automation[0]?.points[0]?.beat).toBe(8);

    state = projectReducer(state, {
      type: "SET_TRACK_AUTOMATION_ENABLED",
      channelId: "trk-drums",
      target: "track.volume",
      enabled: false,
    });
    expect(state.committed.tracks[0]?.automation[0]?.enabled).toBe(false);

    state = projectReducer(state, {
      type: "DELETE_TRACK_AUTOMATION_POINTS",
      channelId: "trk-drums",
      target: "track.volume",
      pointIds: ["ap-1"],
    });
    expect(state.committed.tracks[0]?.automation).toEqual([]);

    state = projectReducer(state, {
      type: "UPSERT_TRACK_AUTOMATION_POINT",
      channelId: "trk-drums",
      target: "track.pan",
      point: { id: "ap-2", beat: 1, value: -0.25 },
    });
    state = projectReducer(state, { type: "UNDO" });
    expect(state.committed.tracks[0]?.automation).toEqual([]);
    state = projectReducer(state, { type: "REDO" });
    expect(state.committed.tracks[0]?.automation[0]?.target).toBe("track.pan");

    state = projectReducer(state, {
      type: "CLEAR_TRACK_AUTOMATION_LANE",
      channelId: "trk-drums",
      target: "track.pan",
    });
    expect(state.committed.tracks[0]?.automation).toEqual([]);
  });

  it("blocks automation edits on missing or locked tracks without history", () => {
    let state = createInitialStore();
    const revision = state.contentRevision;
    state = projectReducer(state, {
      type: "UPSERT_TRACK_AUTOMATION_POINT",
      channelId: "missing",
      target: "track.volume",
      point: { beat: 1, value: 1 },
    });
    expect(state.contentRevision).toBe(revision);

    const lockedTrack = state.committed.tracks[0]!;
    state = {
      ...state,
      committed: {
        ...state.committed,
        tracks: state.committed.tracks.map((track) =>
          track.id === lockedTrack.id ? { ...track, locked: true } : track,
        ),
      },
    };
    state = projectReducer(state, {
      type: "UPSERT_TRACK_AUTOMATION_POINT",
      channelId: lockedTrack.id,
      target: "track.volume",
      point: { beat: 1, value: 1 },
    });
    expect(state.contentRevision).toBe(revision);
  });

  it("no-ops identical automation upserts", () => {
    let state = createInitialStore();
    state = projectReducer(state, {
      type: "UPSERT_TRACK_AUTOMATION_POINT",
      channelId: "trk-drums",
      target: "track.volume",
      point: { id: "ap-1", beat: 2, value: 0.6 },
    });
    const revision = state.contentRevision;
    state = projectReducer(state, {
      type: "UPSERT_TRACK_AUTOMATION_POINT",
      channelId: "trk-drums",
      target: "track.volume",
      point: { id: "ap-1", beat: 2, value: 0.6 },
    });
    expect(state.contentRevision).toBe(revision);
  });

  it("rejects invalid targets and invalid point input without history", () => {
    let state = createInitialStore();
    const revision = state.contentRevision;

    state = projectReducer(state, {
      type: "UPSERT_TRACK_AUTOMATION_POINT",
      channelId: "trk-drums",
      target: "track.insert.eq.lowDb" as "track.volume",
      point: { beat: 1, value: 1 },
    });
    expect(state.contentRevision).toBe(revision);

    state = projectReducer(state, {
      type: "UPSERT_TRACK_AUTOMATION_POINT",
      channelId: "trk-drums",
      target: "track.volume",
      point: { beat: 1, value: Number.NaN },
    });
    expect(state.contentRevision).toBe(revision);

    state = projectReducer(state, {
      type: "MOVE_TRACK_AUTOMATION_POINTS",
      channelId: "trk-drums",
      target: "track.pan",
      moves: [{ pointId: "missing", beat: Number.POSITIVE_INFINITY }],
    });
    expect(state.contentRevision).toBe(revision);
  });

  it("clamps upsert beats to the current project end", () => {
    let state = createInitialStore();
    state = projectReducer(state, {
      type: "UPSERT_TRACK_AUTOMATION_POINT",
      channelId: "trk-drums",
      target: "track.volume",
      point: { beat: 9999, value: 0.5 },
    });
    const endBeat =
      state.committed.lengthBars * barBeats(state.committed.timeSignature);
    expect(state.committed.tracks[0]?.automation[0]?.points[0]?.beat).toBe(endBeat);
  });

  it("batch-moves selected automation points in one history entry", () => {
    let state = createInitialStore();
    state = projectReducer(state, {
      type: "UPSERT_TRACK_AUTOMATION_POINT",
      channelId: "trk-drums",
      target: "track.volume",
      point: { id: "ap-1", beat: 2, value: 0.5 },
    });
    state = projectReducer(state, {
      type: "UPSERT_TRACK_AUTOMATION_POINT",
      channelId: "trk-drums",
      target: "track.volume",
      point: { id: "ap-2", beat: 4, value: 1 },
    });
    const revisionBefore = state.contentRevision;

    state = projectReducer(state, {
      type: "MOVE_TRACK_AUTOMATION_POINTS",
      channelId: "trk-drums",
      target: "track.volume",
      moves: [
        { pointId: "ap-1", beat: 3, value: 0.5 },
        { pointId: "ap-2", beat: 5, value: 1 },
      ],
    });

    expect(state.contentRevision).toBe(revisionBefore + 1);
    expect(state.committed.tracks[0]?.automation[0]?.points.map((point) => point.beat)).toEqual([
      3, 5,
    ]);

    state = projectReducer(state, { type: "UNDO" });
    expect(state.committed.tracks[0]?.automation[0]?.points.map((point) => point.beat)).toEqual([
      2, 4,
    ]);
  });
});

function previewMidiClip(id: string) {
  return {
    id,
    trackId: "trk-drums",
    name: "Clip",
    startBeat: 0,
    durationBeats: 4,
    locked: false,
    notes: [],
  };
}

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

import { describe, expect, it } from "vitest";

import { DEMO_PROJECT } from "./demo";
import { DEMO_AUDIO_TRACK } from "./test-fixtures";
import {
  buildAffectedMidiClips,
  buildFollowUpScope,
  collectEffectiveMidiClipPatches,
  derivePostApplyMidiSelection,
  midiClipBarRange,
  resolvePostApplyBarRange,
} from "./apply-midi-selection";
import { applyPatches } from "./helpers";
import { createInitialStore, projectReducer } from "./store";
import type { MidiClip, ProjectPatch } from "./types";

const timeSignature = DEMO_PROJECT.timeSignature;

function midiClip(
  id: string,
  trackId: string,
  startBeat: number,
  durationBeats: number,
): MidiClip {
  return {
    id,
    trackId,
    name: id,
    startBeat,
    durationBeats,
    locked: false,
    notes: [{ id: `n-${id}`, pitch: 60, startBeat, durationBeats: 0.25, velocity: 100 }],
  };
}

const addPatch = (
  clip: MidiClip,
): ProjectPatch => ({ type: "addMidiClip", trackId: clip.trackId, clip });

const replacePatch = (
  trackId: string,
  clipId: string,
  clip: MidiClip,
): ProjectPatch => ({ type: "replaceMidiClip", trackId, clipId, clip });

describe("collectEffectiveMidiClipPatches", () => {
  it("deduplicates repeated replacements to the final clip id", () => {
    const first = midiClip("clip-a", "trk-drums", 32, 32);
    const second = midiClip("clip-b", "trk-drums", 32, 32);
    const patches = [
      addPatch(first),
      replacePatch("trk-drums", "clip-a", second),
      replacePatch("trk-drums", "clip-b", midiClip("clip-c", "trk-drums", 32, 32)),
    ];
    expect(collectEffectiveMidiClipPatches(patches).map((patch) => patch.clip.id)).toEqual([
      "clip-c",
    ]);
  });
});

describe("derivePostApplyMidiSelection", () => {
  const existingSelection = DEMO_PROJECT.selection;

  it("preserves selection when no MIDI patches are present", () => {
    const project = DEMO_PROJECT;
    expect(
      derivePostApplyMidiSelection(existingSelection, [], project),
    ).toEqual(existingSelection);
  });

  it("selects added clip ids and clears noteIds", () => {
    const clip = midiClip("clip-new", "trk-drums", 32, 32);
    const project = applyPatches(DEMO_PROJECT, [addPatch(clip)]);
    const selection = derivePostApplyMidiSelection(
      { ...existingSelection, noteIds: ["n-old"] },
      [addPatch(clip)],
      project,
    );
    expect(selection.clipIds).toEqual(["clip-new"]);
    expect(selection.trackIds).toEqual(["trk-drums"]);
    expect(selection.noteIds).toEqual([]);
  });

  it("uses replaced clip id when replacement changes id", () => {
    const oldClip = midiClip("clip-old", "trk-drums", 32, 32);
    const newClip = midiClip("clip-new", "trk-drums", 32, 32);
    const project = applyPatches(DEMO_PROJECT, [
      addPatch(oldClip),
      replacePatch("trk-drums", "clip-old", newClip),
    ]);
    const selection = derivePostApplyMidiSelection(
      existingSelection,
      [replacePatch("trk-drums", "clip-old", newClip)],
      project,
    );
    expect(selection.clipIds).toEqual(["clip-new"]);
  });

  it("unions bar ranges rounded outward to project bars", () => {
    const clipA = midiClip("clip-a", "trk-drums", 33, 30);
    const clipB = midiClip("clip-b", "trk-bass", 64, 30);
    const project = applyPatches(DEMO_PROJECT, [addPatch(clipA), addPatch(clipB)]);
    const selection = derivePostApplyMidiSelection(
      existingSelection,
      [addPatch(clipA), addPatch(clipB)],
      project,
    );
    expect(selection.barRange).toEqual({ startBar: 8, endBar: 24 });
    expect(midiClipBarRange(clipA, timeSignature)).toEqual({ startBar: 8, endBar: 16 });
  });

  it("preserves a wider pre-Apply bar range when it contains the generated union", () => {
    const clip = midiClip("clip-new", "trk-drums", 32, 32);
    const project = applyPatches(DEMO_PROJECT, [addPatch(clip)]);
    const selection = derivePostApplyMidiSelection(
      {
        ...existingSelection,
        barRange: { startBar: 8, endBar: 24 },
      },
      [addPatch(clip)],
      project,
    );
    expect(selection.barRange).toEqual({ startBar: 8, endBar: 24 });
  });

  it("uses generated union when it extends beyond the pre-Apply bar range", () => {
    const clip = midiClip("clip-new", "trk-drums", 32, 64);
    const project = applyPatches(DEMO_PROJECT, [addPatch(clip)]);
    const selection = derivePostApplyMidiSelection(
      {
        ...existingSelection,
        barRange: { startBar: 8, endBar: 16 },
      },
      [addPatch(clip)],
      project,
    );
    expect(selection.barRange).toEqual({ startBar: 8, endBar: 24 });
  });

  it("keeps matching bar range when generated union equals selection", () => {
    const clip = midiClip("clip-new", "trk-drums", 32, 32);
    const project = applyPatches(DEMO_PROJECT, [addPatch(clip)]);
    const selection = derivePostApplyMidiSelection(
      {
        ...existingSelection,
        barRange: { startBar: 8, endBar: 16 },
      },
      [addPatch(clip)],
      project,
    );
    expect(selection.barRange).toEqual({ startBar: 8, endBar: 16 });
  });

  it("only includes ids that exist in the committed project", () => {
    const clip = midiClip("clip-missing", "trk-drums", 32, 32);
    const selection = derivePostApplyMidiSelection(
      existingSelection,
      [addPatch(clip)],
      DEMO_PROJECT,
    );
    expect(selection).toEqual(existingSelection);
  });
});

describe("resolvePostApplyBarRange", () => {
  it("returns generated union when existing range is null", () => {
    expect(resolvePostApplyBarRange(null, { startBar: 8, endBar: 16 })).toEqual({
      startBar: 8,
      endBar: 16,
    });
  });
});

describe("APPLY_PREVIEW selection continuity", () => {
  it("restores prior project and selection on undo", () => {
    const clip = midiClip("clip-generated", "trk-drums", 32, 32);
    let state = createInitialStore({
      ...DEMO_PROJECT,
      selection: {
        trackIds: ["trk-drums"],
        clipIds: [],
        noteIds: ["n-piano"],
        barRange: { startBar: 8, endBar: 16 },
      },
    });
    const before = state.committed.selection;

    state = projectReducer(state, {
      type: "START_PREVIEW",
      transaction: {
        takes: [{ id: "take-drums", name: "Drums", patches: [addPatch(clip)] }],
        activeTakeId: "take-drums",
      },
    });
    state = projectReducer(state, { type: "APPLY_PREVIEW" });

    expect(state.committed.selection.clipIds).toEqual(["clip-generated"]);
    expect(state.committed.selection.noteIds).toEqual([]);
    expect(state.committed.selection.barRange).toEqual({ startBar: 8, endBar: 16 });

    state = projectReducer(state, { type: "UNDO" });
    expect(state.committed.selection).toEqual(before);
  });

  it("leaves selection unchanged on reject", () => {
    const clip = midiClip("clip-generated", "trk-drums", 32, 32);
    const selection = {
      trackIds: ["trk-drums"],
      clipIds: [],
      noteIds: [],
      barRange: { startBar: 8, endBar: 16 },
    };
    let state = createInitialStore({ ...DEMO_PROJECT, selection });
    state = projectReducer(state, {
      type: "START_PREVIEW",
      transaction: {
        takes: [{ id: "take-drums", name: "Drums", patches: [addPatch(clip)] }],
        activeTakeId: "take-drums",
      },
    });
    state = projectReducer(state, { type: "REJECT_PREVIEW" });
    expect(state.committed.selection).toEqual(selection);
  });

  it("uses only the active take patches for drop pack selection", () => {
    const drums = midiClip("clip-drums", "trk-drums", 32, 32);
    const bass = midiClip("clip-bass", "trk-bass", 32, 32);
    const chords = midiClip("clip-chords", "trk-chords", 32, 32);
    let state = createInitialStore(DEMO_PROJECT);
    state = projectReducer(state, {
      type: "START_PREVIEW",
      transaction: {
        takes: [
          {
            id: "take-a",
            name: "Full",
            patches: [addPatch(drums), addPatch(bass), addPatch(chords)],
          },
          {
            id: "take-b",
            name: "Minimal",
            patches: [addPatch(drums), addPatch(bass)],
          },
        ],
        activeTakeId: "take-b",
      },
    });
    state = projectReducer(state, { type: "APPLY_PREVIEW" });
    expect([...state.committed.selection.clipIds].sort()).toEqual(["clip-bass", "clip-drums"]);
  });

  it("preserves selection for audio-only preview apply", () => {
    const selection = {
      trackIds: ["trk-drums"],
      clipIds: ["clip-drums-drop1"],
      noteIds: ["n-k1"],
      barRange: { startBar: 8, endBar: 16 },
    };
    let state = createInitialStore({
      ...DEMO_PROJECT,
      tracks: [...DEMO_PROJECT.tracks, DEMO_AUDIO_TRACK],
      selection,
    });
    state = projectReducer(state, {
      type: "START_PREVIEW",
      transaction: {
        takes: [
          {
            id: "take-audio",
            name: "Audio",
            patches: [
              {
                type: "addAudioClip",
                trackId: "trk-vox",
                clip: {
                  id: "clip-audio",
                  trackId: "trk-vox",
                  name: "Layer",
                  startBeat: 0,
                  durationBeats: 16,
                  assetPath: "assets/test.wav",
                  locked: false,
                  sourceOffsetBeats: 0,
                  gain: 1,
                  fadeInBeats: 0,
                  fadeOutBeats: 0,
                  fadeInOffsetBeats: 0,
                  fadeOutOffsetBeats: 0,
                  fadeOutAnchorBeats: 0,
                },
              },
            ],
          },
        ],
        activeTakeId: "take-audio",
      },
    });
    state = projectReducer(state, { type: "APPLY_PREVIEW" });
    expect(state.committed.selection).toEqual(selection);
  });

  it("commits mixed MIDI and audio layers but selects generated MIDI only", () => {
    const midiClipPatch = midiClip("clip-generated", "trk-drums", 32, 32);
    const selection = {
      trackIds: ["trk-drums"],
      clipIds: [],
      noteIds: [],
      barRange: { startBar: 8, endBar: 24 },
    };
    let state = createInitialStore({
      ...DEMO_PROJECT,
      tracks: [...DEMO_PROJECT.tracks, DEMO_AUDIO_TRACK],
      selection,
    });
    state = projectReducer(state, {
      type: "START_PREVIEW",
      transaction: {
        takes: [
          {
            id: "take-mixed",
            name: "Mixed",
            patches: [
              addPatch(midiClipPatch),
              {
                type: "addAudioClip",
                trackId: "trk-vox",
                clip: {
                  id: "clip-audio-layer",
                  trackId: "trk-vox",
                  name: "Layer",
                  startBeat: 32,
                  durationBeats: 32,
                  assetPath: "assets/test.wav",
                  locked: false,
                  sourceOffsetBeats: 0,
                  gain: 1,
                  fadeInBeats: 0,
                  fadeOutBeats: 0,
                  fadeInOffsetBeats: 0,
                  fadeOutOffsetBeats: 0,
                  fadeOutAnchorBeats: 0,
                },
              },
            ],
          },
        ],
        activeTakeId: "take-mixed",
      },
    });
    state = projectReducer(state, { type: "APPLY_PREVIEW" });

    const audioTrack = state.committed.tracks.find((track) => track.id === "trk-vox");
    expect(audioTrack?.kind === "audio" ? audioTrack.clips : []).toHaveLength(1);
    expect(state.committed.selection.clipIds).toEqual(["clip-generated"]);
    expect(state.committed.selection.trackIds).toEqual(["trk-drums"]);
    expect(state.committed.selection.barRange).toEqual({ startBar: 8, endBar: 24 });
  });
});

describe("buildAffectedMidiClips", () => {
  it("caps affected clips at three", () => {
    const patches = [
      addPatch(midiClip("c1", "trk-drums", 32, 32)),
      addPatch(midiClip("c2", "trk-bass", 32, 32)),
      addPatch(midiClip("c3", "trk-chords", 32, 32)),
      addPatch(midiClip("c4", "trk-lead", 32, 32)),
    ];
    const project = applyPatches(DEMO_PROJECT, patches);
    expect(buildAffectedMidiClips(patches, project)).toHaveLength(3);
  });

  it("builds follow-up scope from affected clips", () => {
    const clip = midiClip("clip-new", "trk-drums", 32, 32);
    const project = applyPatches(DEMO_PROJECT, [addPatch(clip)]);
    const affected = buildAffectedMidiClips([addPatch(clip)], project);
    expect(buildFollowUpScope(affected)).toMatchObject({
      clipIds: ["clip-new"],
      trackIds: ["trk-drums"],
      barRange: { startBar: 8, endBar: 16 },
    });
  });
});

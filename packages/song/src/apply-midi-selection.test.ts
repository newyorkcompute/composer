import { describe, expect, it } from "vitest";

import { DEMO_PROJECT } from "./demo";
import { DEMO_AUDIO_TRACK } from "./test-fixtures";
import {
  buildAffectedMidiClips,
  buildFollowUpScope,
  collectEffectiveMidiClipPatches,
  midiClipBarRange,
  selectionAfterReplacingClips,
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

describe("midiClipBarRange", () => {
  it("rounds outward to whole bars", () => {
    const clip = midiClip("clip-a", "trk-drums", 33, 30);
    expect(midiClipBarRange(clip, timeSignature)).toEqual({ startBar: 8, endBar: 16 });
  });
});

describe("selectionAfterReplacingClips", () => {
  const old = midiClip("clip-old", "trk-drums", 32, 32);
  const project = applyPatches(DEMO_PROJECT, [addPatch(old)]);
  const selection = { ...DEMO_PROJECT.selection, clipIds: ["clip-old"], noteIds: ["n-clip-old"] };
  const after = (selected: typeof selection, patches: ProjectPatch[]) =>
    selectionAfterReplacingClips(selected, patches, applyPatches(project, patches));

  it("does not select a new part", () => {
    const patches = [addPatch(midiClip("clip-new", "trk-bass", 32, 32))];
    expect(after(selection, patches)).toBe(selection);
  });

  it("moves on to the clip that replaced a selected one, without the notes that are gone", () => {
    const patches = [
      replacePatch("trk-drums", "clip-old", midiClip("clip-b", "trk-drums", 32, 32)),
      replacePatch("trk-drums", "clip-b", midiClip("clip-c", "trk-drums", 32, 32)),
    ];
    expect(after(selection, patches)).toEqual({ ...selection, clipIds: ["clip-c"], noteIds: [] });
  });

  it("leaves a replaced clip alone that was not selected", () => {
    const nothing = { ...selection, clipIds: [], noteIds: [] };
    const patches = [replacePatch("trk-drums", "clip-old", midiClip("clip-b", "trk-drums", 32, 32))];
    expect(after(nothing, patches)).toBe(nothing);
  });
});

describe("APPLY_PREVIEW selection continuity", () => {
  it("keeps the selection, also on undo", () => {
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

    expect(state.committed.selection).toEqual(before);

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

  it("commits mixed MIDI and audio layers without selecting them", () => {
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
    expect(state.committed.selection).toEqual(selection);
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

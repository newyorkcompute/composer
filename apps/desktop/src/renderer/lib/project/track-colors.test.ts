import { describe, expect, it } from "vitest";
import {
  createProjectFileDocument,
  parseProjectFile,
} from "@composer/desktop/shared/project-file";
import { EMPTY_PROJECT } from "./empty";
import { applyPatches, createEmptyMidiTrack, duplicateTrack } from "./helpers";
import { createInitialStore, projectReducer } from "./store";
import type { MidiTrack, Project } from "./types";

const track = (id: string): MidiTrack => ({ ...createEmptyMidiTrack(id), id });
const project = (...ids: string[]): Project => ({ ...EMPTY_PROJECT, tracks: ids.map(track) });
const colors = ({ tracks }: Project) =>
  Object.fromEntries(tracks.map(({ id, colorSlot }) => [id, colorSlot]));

describe("track colors", () => {
  it("keeps the colors an older project was shown with", () => {
    const { committed } = createInitialStore(project("c", "a", "b"));
    expect(colors(committed)).toEqual({ a: 0, b: 1, c: 2 });
  });

  it("gives an added track a free color and leaves the others alone", () => {
    let store = createInitialStore(project("m", "n"));
    store = projectReducer(store, { type: "ADD_MIDI_TRACK", track: track("a"), afterTrackId: "m" });
    expect(colors(store.committed)).toEqual({ m: 0, n: 1, a: 2 });
  });

  it("reuses the color of a removed track, and undo brings the old one back", () => {
    let store = createInitialStore(project("a", "b", "c"));
    store = projectReducer(store, { type: "REMOVE_TRACKS", trackIds: ["b"] });
    const added = projectReducer(store, { type: "ADD_MIDI_TRACK", track: track("d") });
    expect(colors(added.committed)).toEqual({ a: 0, c: 2, d: 1 });
    const undone = projectReducer(store, { type: "UNDO" });
    expect(colors(undone.committed)).toEqual({ a: 0, b: 1, c: 2 });
  });

  it("shares colors evenly once all are used", () => {
    let store = createInitialStore(project("a", "b", "c", "d", "e", "f", "g"));
    for (const id of ["h", "i"]) {
      store = projectReducer(store, { type: "ADD_MIDI_TRACK", track: track(id) });
    }
    expect(colors(store.committed)).toMatchObject({ h: 0, i: 1 });
  });

  it("gives tracks from chat and duplicates their own color", () => {
    const { committed } = createInitialStore(project("a", "b"));
    const next = applyPatches(committed, [
      { type: "addMidiTrack", track: track("0") },
      {
        type: "addMidiTrack",
        track: duplicateTrack(committed.tracks[0]!, { includeContent: false }) as MidiTrack,
      },
    ]);
    expect(next.tracks.map((added) => added.colorSlot)).toEqual([0, 1, 2, 3]);
  });

  it("saves colors with the project", () => {
    let store = createInitialStore(project("m", "n"));
    store = projectReducer(store, { type: "ADD_MIDI_TRACK", track: track("a") });
    const file: unknown = JSON.parse(JSON.stringify(createProjectFileDocument(store.committed)));
    const opened = createInitialStore(parseProjectFile(file).project);
    expect(colors(opened.committed)).toEqual({ m: 0, n: 1, a: 2 });
  });
});

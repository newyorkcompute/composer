import { describe, expect, it } from "vitest";
import { barBeats, parseTimeSignature } from "@composer/desktop/shared/time-signature";
import { createEmptyMidiTrack } from "./helpers";
import { EMPTY_PROJECT } from "./empty";
import { createInitialStore, projectReducer } from "./store";
import { withTimeSignature } from "./time-signature";
import type { Project } from "./types";

const WALTZ = { beatsPerBar: 3, beatUnit: 4 };
const TWELVE_EIGHT = { beatsPerBar: 12, beatUnit: 8 };

const section = (id: string, startBar: number, endBar: number) => ({ id, name: id, startBar, endBar });

function songUntil(endBeat: number, overrides: Partial<Project> = {}): Project {
  const track = createEmptyMidiTrack("Keys");
  const clip = {
    id: "clip",
    trackId: track.id,
    name: "Keys",
    startBeat: 0,
    durationBeats: endBeat,
    notes: [],
    locked: false,
  };
  return { ...EMPTY_PROJECT, tracks: [{ ...track, clips: [clip] }], ...overrides };
}

describe("time signatures", () => {
  it("measures a bar in quarter notes", () => {
    const beats = ["3/4", "6/8", "7/8", "12/8"].map((label) => barBeats(parseTimeSignature(label)!));
    expect(beats).toEqual([3, 3, 3.5, 6]);
  });

  it("rejects what is not a time signature", () => {
    expect(["0/4", "4/3", "33/4", "waltz"].map(parseTimeSignature)).toEqual([null, null, null, null]);
  });
});

describe("withTimeSignature", () => {
  it("adds the bars that a full song needs, and keeps its music in place", () => {
    const song = songUntil(128);
    const waltz = withTimeSignature(song, WALTZ);
    expect(waltz.lengthBars).toBe(43);
    expect(waltz.tracks).toBe(song.tracks);
  });

  it("does not lengthen a project that has room", () => {
    expect(withTimeSignature(songUntil(16), WALTZ).lengthBars).toBe(32);
  });

  it("keeps sections over their music, without overlaps", () => {
    const sections = [section("Verse", 0, 6), section("Fill", 6, 7), section("Chorus", 7, 12)];
    const project = songUntil(48, { sections });
    expect(withTimeSignature(project, WALTZ).sections).toEqual([
      section("Verse", 0, 8),
      section("Fill", 8, 9),
      section("Chorus", 9, 16),
    ]);
    const tight = [section("A", 0, 1), section("B", 1, 2), section("C", 2, 3)];
    const compound = withTimeSignature({ ...project, sections: tight, timeSignature: WALTZ }, TWELVE_EIGHT);
    expect(compound.sections).toEqual([section("A", 0, 1), section("B", 1, 2), section("C", 2, 3)]);
  });

  it("keeps the sections of a song without music as long as they were planned", () => {
    const project = { ...EMPTY_PROJECT, sections: [section("Verse", 0, 8)] };
    expect(withTimeSignature(project, WALTZ).sections).toEqual(project.sections);
  });

  it("keeps the selected bars inside the project", () => {
    const project = EMPTY_PROJECT;
    const selection = { ...project.selection, barRange: { startBar: 28, endBar: 32 } };
    expect(withTimeSignature({ ...project, selection }, WALTZ).selection.barRange).toEqual({
      startBar: 31,
      endBar: 32,
    });
  });

  it("is one undo step", () => {
    const store = createInitialStore(songUntil(128));
    const changed = projectReducer(store, { type: "SET_TIME_SIGNATURE", timeSignature: WALTZ });
    expect(changed.committed.timeSignature).toEqual(WALTZ);
    expect(projectReducer(changed, { type: "UNDO" }).committed).toEqual(store.committed);
  });
});

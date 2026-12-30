import { describe, expect, it } from "vitest";
import { EMPTY_PROJECT } from "./empty";
import { applyPatches, createEmptyAudioTrack, createEmptyMidiTrack } from "./helpers";
import {
  arrangedRange,
  canArrangeBars,
  deleteBarsPieces,
  duplicateBarsPieces,
  insertBarsPieces,
  lockedAfterBar,
  moveBarsPieces,
} from "./arrange-bars";
import { evaluateAutomationAtBeat } from "./track-automation";
import { createInitialStore, projectReducer } from "./store";
import { DEFAULT_AUDIO_CLIP_FIELDS, type AudioClip, type MidiClip, type Project, type SongPiece } from "./types";

const arrange = (pieces: readonly SongPiece[]) => ({
  type: "arrangeBars" as const,
  pieces,
  idSeed: "x",
});

const insert = (overrides = {}) =>
  arrange(insertBarsPieces({ lengthBars: 16 }, { atBar: 4, bars: 2, ...overrides }));

const audioClip = (id: string, startBeat: number, durationBeats: number): AudioClip => ({
  ...DEFAULT_AUDIO_CLIP_FIELDS,
  id,
  trackId: "audio",
  name: id,
  startBeat,
  durationBeats,
  assetPath: "assets/a.wav",
  locked: false,
});

function song(overrides: Partial<Project> = {}): Project {
  const notes = [0, 20].map((startBeat) => ({
    id: `n${startBeat}`,
    pitch: 60,
    startBeat,
    durationBeats: 1,
    velocity: 1,
  }));
  const keys: MidiClip = {
    id: "keys",
    trackId: "midi",
    name: "keys",
    startBeat: 0,
    durationBeats: 32,
    notes,
    locked: false,
  };
  return {
    ...EMPTY_PROJECT,
    lengthBars: 16,
    tracks: [
      {
        ...createEmptyAudioTrack("Audio"),
        id: "audio",
        clips: [audioClip("before", 0, 8), audioClip("across", 8, 16), audioClip("after", 24, 8)],
        automation: [
          {
            target: "track.volume",
            enabled: true,
            interpolation: "linear",
            points: [
              { id: "a", beat: 12, value: 0 },
              { id: "b", beat: 20, value: 1 },
            ],
          },
        ],
      },
      { ...createEmptyMidiTrack("Keys"), id: "midi", clips: [keys] },
    ],
    sections: [
      { id: "s1", name: "Verse", startBar: 0, endBar: 6 },
      { id: "s2", name: "Chorus", startBar: 6, endBar: 8 },
    ],
    ...overrides,
  };
}

const spans = (project: Project, track: number) =>
  project.tracks[track]!.clips.map(({ startBeat, durationBeats }) => [startBeat, durationBeats]);

describe("inserting bars", () => {
  it("moves everything after the bar on every track, and cuts clips that cross it", () => {
    const opened = applyPatches(song(), [insert()]);
    expect(opened.lengthBars).toBe(18);
    expect(spans(opened, 0)).toEqual([[0, 8], [8, 8], [24, 8], [32, 8]]);
    expect(spans(opened, 1)).toEqual([[0, 16], [24, 16]]);
    const [, right] = opened.tracks[0]!.clips.slice(1) as AudioClip[];
    expect(right!.sourceOffsetBeats).toBe(8);
    const [, laterKeys] = opened.tracks[1]!.clips as MidiClip[];
    expect(laterKeys!.notes.map(({ startBeat }) => startBeat)).toEqual([28]);
  });

  it("holds a curve at the value it had where the song was cut", () => {
    const [{ automation }] = applyPatches(song(), [insert()]).tracks as [Project["tracks"][number]];
    expect(automation[0]!.points.map(({ beat, value }) => [beat, value])).toEqual([
      [12, 0],
      [16, 0.5],
      [24, 0.5],
      [28, 1],
    ]);
  });

  it("moves the curves of groups and of the whole mix along", () => {
    const automation = (target: "track.volume" | "master.volume") => [
      {
        target,
        enabled: true,
        interpolation: "linear" as const,
        points: [{ id: "c", beat: 16, value: 1 }, { id: "d", beat: 32, value: 0 }],
      },
    ];
    const group = {
      id: "grp",
      name: "All",
      mute: false,
      solo: false,
      volume: 1,
      inserts: [],
      automation: automation("track.volume"),
      colorSlot: 0,
      collapsed: false,
    };
    const base = song({ groups: [group], masterAutomation: automation("master.volume") });
    const opened = applyPatches(base, [insert()]);
    for (const curves of [opened.groups[0]!.automation, opened.masterAutomation]) {
      expect(curves[0]!.points.at(-1)).toMatchObject({ beat: 40, value: 0 });
    }
  });

  it("widens the section around the bar, or cuts it to make room for another", () => {
    const bars = (project: Project) =>
      project.sections.map(({ name, startBar, endBar }) => [name, startBar, endBar]);
    expect(bars(applyPatches(song(), [insert()]))).toEqual([["Verse", 0, 8], ["Chorus", 8, 10]]);
    const split = applyPatches(song(), [
      insert({ splitsSection: true }),
      { type: "addSection", section: { id: "new", name: "Breakdown", startBar: 4, endBar: 6 } },
    ]);
    expect(bars(split)).toEqual([
      ["Verse", 0, 4],
      ["Breakdown", 4, 6],
      ["Verse", 6, 8],
      ["Chorus", 8, 10],
    ]);
  });

  it("gives the same song every time, and one undo takes it back", () => {
    const store = createInitialStore(song());
    const action = { type: "COMMIT_PATCHES" as const, patches: [insert()] };
    const edited = projectReducer(store, action);
    expect(projectReducer(store, action).committed).toEqual(edited.committed);
    expect(projectReducer(edited, { type: "UNDO" }).committed.tracks).toEqual(store.committed.tracks);
  });

  it("names the locked clips and tracks that would move", () => {
    const project = song();
    const [audio, midi] = project.tracks as [Project["tracks"][number], Project["tracks"][number]];
    const clips = (audio.clips as AudioClip[]).map((clip) => ({ ...clip, locked: true }));
    const locked = {
      ...project,
      tracks: [{ ...audio, clips }, { ...midi, locked: true }] as Project["tracks"],
    };
    expect(lockedAfterBar(project, 4)).toEqual([]);
    expect(lockedAfterBar(locked, 4)).toEqual(["across", "after", "Keys"]);
  });
});

describe("rearranging bars", () => {
  const sections = (project: Project) =>
    project.sections.map(({ name, startBar, endBar }) => [name, startBar, endBar]);
  const noteStarts = (project: Project) =>
    project.tracks[1]!.clips.flatMap((clip) =>
      "notes" in clip ? clip.notes.map(({ startBeat }) => startBeat) : [],
    );
  const allIds = (project: Project) =>
    project.tracks.flatMap(({ clips, automation }) => [
      ...clips.flatMap((clip) => [clip.id, ...("notes" in clip ? clip.notes.map(({ id }) => id) : [])]),
      ...automation.flatMap(({ points }) => points.map(({ id }) => id)),
    ]);
  const volumeAt = (project: Project, beat: number) =>
    evaluateAutomationAtBeat({
      lane: project.tracks[0]!.automation[0],
      baseValue: project.tracks[0]!.volume,
      beat,
    });
  const chorus = { startBar: 6, endBar: 8 };

  it("moves a section with the music of every track", () => {
    const before = song({ selection: { ...EMPTY_PROJECT.selection, barRange: chorus } });
    const after = applyPatches(before, [arrange(moveBarsPieces(before, chorus, 0))]);
    expect(after.lengthBars).toBe(16);
    expect(sections(after)).toEqual([["Chorus", 0, 2], ["Verse", 2, 8]]);
    expect(after.selection.barRange).toEqual({ startBar: 0, endBar: 2 });
    expect(spans(after, 0).toSorted(([a], [b]) => a! - b!)).toEqual([[0, 8], [8, 8], [16, 16]]);
    expect(noteStarts(after)).toEqual([8, 28]);
    expect(new Set(allIds(after)).size).toBe(allIds(after).length);
  });

  it("moves a section to a later bar, also past the last one", () => {
    const before = song();
    const verse = { startBar: 0, endBar: 6 };
    const after = applyPatches(before, [arrange(moveBarsPieces(before, verse, 8))]);
    expect(sections(after)).toEqual([["Chorus", 0, 2], ["Verse", 2, 8]]);
    const last = applyPatches(before, [arrange(moveBarsPieces(before, verse, 16))]);
    expect(sections(last)).toEqual([["Chorus", 0, 2], ["Verse", 10, 16]]);
    expect(last.lengthBars).toBe(16);
  });

  it("copies a section right after itself, with ids of its own", () => {
    const before = song();
    const after = applyPatches(before, [arrange(duplicateBarsPieces(before, chorus))]);
    expect(after.lengthBars).toBe(18);
    expect(sections(after)).toEqual([["Verse", 0, 6], ["Chorus", 6, 8], ["Chorus", 8, 10]]);
    expect(new Set(after.sections.map(({ id }) => id)).size).toBe(3);
    // The clip that ends with the section is whole in both.
    expect(spans(after, 0)).toEqual([[0, 8], [8, 16], [24, 8], [32, 8]]);
    expect(new Set(allIds(after)).size).toBe(allIds(after).length);
  });

  it("leaves the ids and the loop with the original when a copy goes before it", () => {
    const before = song();
    const pieces = duplicateBarsPieces(before, chorus, { toBar: 0 });
    const after = applyPatches(before, [arrange(pieces)]);
    const idAt = (project: Project, bar: number) =>
      project.sections.find(({ startBar }) => startBar === bar)?.id;
    expect(idAt(after, 8)).toBe(idAt(before, 6));
    expect(idAt(after, 0)).not.toBe(idAt(before, 6));
    const keysAt = (project: Project, beat: number) =>
      (project.tracks[1]!.clips as readonly MidiClip[]).find(({ startBeat }) => startBeat === beat);
    expect(keysAt(after, 8)?.id).toBe("keys");
    expect(keysAt(after, 8)?.notes.map(({ id }) => id)).toEqual(["n0", "n20"]);
    expect(new Set(allIds(after)).size).toBe(allIds(after).length);
    expect(arrangedRange(chorus, pieces)).toEqual({ startBar: 8, endBar: 10 });
  });

  it("deletes bars and closes the gap, inside a section too", () => {
    const before = song();
    const after = applyPatches(before, [arrange(deleteBarsPieces(before, { startBar: 4, endBar: 7 }))]);
    expect(after.lengthBars).toBe(13);
    expect(sections(after)).toEqual([["Verse", 0, 4], ["Chorus", 4, 5]]);
    expect(spans(after, 0)).toEqual([[0, 8], [8, 8], [16, 4]]);
    const inside = applyPatches(before, [arrange(deleteBarsPieces(before, { startBar: 1, endBar: 2 }))]);
    expect(sections(inside)).toEqual([["Verse", 0, 5], ["Chorus", 5, 7]]);
    const all = applyPatches(before, [arrange(deleteBarsPieces(before, { startBar: 0, endBar: 16 }))]);
    expect(all.lengthBars).toBe(1);
    expect(all.tracks.flatMap(({ clips }) => [...clips])).toEqual([]);
  });

  it("keeps the values that each part of a curve played with", () => {
    const before = song();
    const after = applyPatches(before, [
      arrange(moveBarsPieces(before, { startBar: 4, endBar: 6 }, 1)),
    ]);
    // Bars 5 and 6 are now bars 2 and 3. The curve starts at beat 12, so beat 4 had no curve yet.
    const moved = [[1, 1], [5, 17], [9, 21], [13, 5], [21.5, 13.5], [30, 30]];
    for (const [now, was] of moved) {
      expect(volumeAt(after, now!)).toBeCloseTo(volumeAt(before, was!), 5);
    }
  });

  it("adds no points to a curve that it does not cut", () => {
    const before = song();
    const after = applyPatches(before, [arrange(duplicateBarsPieces(before, chorus))]);
    expect(after.tracks[0]!.automation[0]!.points.map(({ id }) => id)).toEqual(["a", "b"]);
  });

  it("keeps clips that hang over the end of the project", () => {
    const before = song({ lengthBars: 7 });
    const after = applyPatches(before, [
      arrange(moveBarsPieces(before, { startBar: 6, endBar: 7 }, 0)),
    ]);
    expect(spans(after, 0)).toContainEqual([28, 4]);
    expect(after.lengthBars).toBe(7);
  });

  it("refuses to change what is locked, or to outgrow a project file", () => {
    const before = song();
    const [audio, midi] = before.tracks as [Project["tracks"][number], Project["tracks"][number]];
    const locked = { ...before, tracks: [audio, { ...midi, locked: true }] };
    expect(canArrangeBars(before, moveBarsPieces(before, chorus, 0))).toBe(true);
    expect(canArrangeBars(locked, moveBarsPieces(before, chorus, 0))).toBe(false);
    expect(canArrangeBars(before, insertBarsPieces(before, { atBar: 0, bars: 10_000 }))).toBe(false);
    const clips = Array.from({ length: 33 }, (_, bar) => audioClip(`clip${bar}`, bar * 4, 4));
    const busy = song({ lengthBars: 33, tracks: [{ ...createEmptyAudioTrack("Audio"), id: "audio", clips }] });
    const all = { startBar: 0, endBar: 33 };
    expect(canArrangeBars(busy, duplicateBarsPieces(busy, all, { copies: 30 }))).toBe(true);
    expect(canArrangeBars(busy, duplicateBarsPieces(busy, all, { copies: 32 }))).toBe(false);
  });

  it("says where a loop goes", () => {
    const moved = moveBarsPieces({ lengthBars: 16 }, chorus, 0);
    expect(arrangedRange(chorus, moved)).toEqual({ startBar: 0, endBar: 2 });
    expect(arrangedRange({ startBar: 1, endBar: 3 }, moved)).toEqual({ startBar: 3, endBar: 5 });
    expect(arrangedRange({ startBar: 5, endBar: 7 }, moved)).toEqual({ startBar: 5, endBar: 7 });
    expect(arrangedRange(chorus, deleteBarsPieces({ lengthBars: 16 }, chorus))).toBeNull();
  });
});

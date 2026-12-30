import { describe, expect, it } from "vitest";
import { createProjectFile, parseProjectFile } from "./project-file";
import {
  addMidiClipTake,
  createEmptyMidiTrack,
  DEMO_PROJECT,
  duplicateTrack,
  removeMidiClipTakes,
  selectMidiClipTake,
  writeOutMidiClipLoop,
  type MidiClip,
  type Project,
} from "./index";
import { expandedMidiClipNotes } from "./clip-loop";
import { moveMidiClip } from "./clip-edit";
import { createInitialStore, projectReducer } from "./store";

const note = (id: string, pitch: number, startBeat = 8) => ({
  id,
  pitch,
  startBeat,
  durationBeats: 1,
  velocity: 90,
});
const original: MidiClip = {
  id: "clip",
  trackId: "track",
  name: "Recording",
  startBeat: 8,
  durationBeats: 4,
  locked: false,
  notes: [note("a", 60)],
};
const clip = addMidiClipTake(addMidiClipTake(original, [note("b", 62)]), [
  note("c", 64),
  note("d", 65, 11),
]);

const track = { ...createEmptyMidiTrack("Keys"), id: "track", clips: [clip] };
const project: Project = { ...DEMO_PROJECT, tracks: [track] };

describe("MIDI clip takes", () => {
  it("plays a new take and keeps the earlier ones, with their edits", () => {
    expect(clip).toMatchObject({ take: { number: 3 }, notes: [{ id: "c" }, { id: "d" }] });
    const edited = { ...clip, notes: [note("c", 70)] };
    expect(selectMidiClipTake(selectMidiClipTake(edited, 1), 3).notes).toEqual(edited.notes);
    expect(selectMidiClipTake(clip, 9)).toBe(clip);
  });

  it("keeps a whole note that is as short as notes can be", () => {
    const short = { ...original, notes: [{ ...note("a", 60), durationBeats: 0.001 }] };
    expect(selectMidiClipTake(addMidiClipTake(short, []), 1).notes).toEqual(short.notes);
  });

  it("moves other takes with the clip, and cuts them to its length", () => {
    const moved = moveMidiClip(selectMidiClipTake(clip, 1), 8, 64);
    expect(selectMidiClipTake(moved, 3).notes).toMatchObject([
      { startBeat: 16 },
      { startBeat: 19 },
    ]);
    const shorter = { ...moved, durationBeats: 3 };
    expect(selectMidiClipTake(shorter, 3).notes).toMatchObject([{ startBeat: 16 }]);
  });

  it("moves to the newest take left when the playing one goes", () => {
    expect(removeMidiClipTakes(clip, [3])).toMatchObject({
      take: { number: 2 },
      notes: [{ id: "b" }],
      otherTakes: [{ number: 1 }],
    });
    expect(removeMidiClipTakes(clip, [1, 2]).otherTakes).toBeUndefined();
    expect(removeMidiClipTakes(clip, [1, 2, 3])).toBe(clip);
  });

  it("gives a duplicated track note ids of its own", () => {
    const copy = duplicateTrack(track, { includeContent: true });
    const [copied] = copy.clips as MidiClip[];
    expect(copied!.otherTakes!.map(({ notes }) => notes[0]!.id)).not.toEqual(["a", "b"]);
  });

  it("switches in the store without an undo step, and lets go of the old notes", () => {
    const selection = { ...project.selection, clipIds: ["clip"], noteIds: ["c"] };
    const store = createInitialStore({ ...project, selection });
    const next = projectReducer(store, {
      type: "SELECT_CLIP_TAKE",
      clipId: "clip",
      takeNumber: 2,
    });
    expect(next.committed.tracks[0]!.clips[0]).toMatchObject({ take: { number: 2 } });
    expect(next.committed.selection).toMatchObject({ clipIds: ["clip"], noteIds: [] });
    expect(next.past).toHaveLength(0);

    const kept = projectReducer(next, {
      type: "REMOVE_CLIP_TAKES",
      clipId: "clip",
      takeNumbers: [1, 3],
    });
    expect(kept.committed.tracks[0]!.clips[0]).toMatchObject({ notes: [{ id: "b" }] });
    expect(kept.past).toHaveLength(1);
  });

  it("survives saving and opening", () => {
    const opened = parseProjectFile(JSON.parse(JSON.stringify(createProjectFile(project))));
    expect(opened.project.tracks[0]!.clips[0]).toEqual(clip);
  });
});

describe("writeOutMidiClipLoop", () => {
  it("lets a take play the clip's whole length, and every looped take sounds as before", () => {
    let id = 0;
    const pitches = (clip: MidiClip) =>
      expandedMidiClipNotes(clip).map(({ pitch, startBeat }) => [pitch, startBeat]);
    const looped = addMidiClipTake({ ...original, loopLengthBeats: 2 }, [note("b", 62)]);
    const longer = addMidiClipTake(writeOutMidiClipLoop(looped, () => `new-${id++}`, 100)!, [
      note("c", 64),
      note("d", 65, 11),
    ]);
    expect(pitches(longer)).toEqual([[64, 8], [65, 11]]);
    expect(pitches(selectMidiClipTake(longer, 1))).toEqual(pitches(selectMidiClipTake(looped, 1)));
    expect(pitches(selectMidiClipTake(longer, 2))).toEqual([[62, 8], [62, 10]]);
  });

  it("leaves a clip without a loop as it is", () => {
    expect(writeOutMidiClipLoop(original, () => "new", 0)).toBe(original);
  });

  it("gives up when a take, also one that isn't playing, would get too many notes", () => {
    const looped = addMidiClipTake(
      { ...original, loopLengthBeats: 1, notes: [note("a", 60), note("b", 62)] },
      [note("c", 64)],
    );
    expect(writeOutMidiClipLoop(looped, () => "new", 7)).toBeNull();
    expect(writeOutMidiClipLoop(looped, () => "new", 8)).not.toBeNull();
  });

  it("repeats a note that starts before the clip from its own start, as playback does", () => {
    const early = { ...note("a", 60, 7), durationBeats: 2 };
    const looped = { ...original, loopLengthBeats: 2, notes: [early] };
    expect(writeOutMidiClipLoop(looped, () => "new", 100)!.notes).toEqual([
      { ...early, id: "new", startBeat: 9 },
    ]);
  });

  it("leaves out the rest of a note that the clip's end cuts too short to save", () => {
    const looped = { ...original, loopLengthBeats: 2, notes: [note("a", 60, 9.9995)] };
    const { notes } = writeOutMidiClipLoop(looped, () => "new", 100)!;
    expect(notes.map(({ startBeat }) => startBeat)).toEqual([9.9995]);
  });
});

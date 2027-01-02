import { describe, expect, it } from "vitest";

import { addClipTake, clipTakes, removeClipTakes, selectTakeInProject } from "./clip-takes";
import { splitMidiClipAtBeat } from "./clip-edit";
import { EMPTY_PROJECT } from "./empty";
import { applyPatches, createEmptyAudioTrack, createEmptyMidiTrack } from "./helpers";
import { joinMidiClips } from "./join-clips";
import { addMidiClipTake, midiClipTakes, removeMidiClipTakes } from "./midi-clip-takes";
import { createProjectFile, parseProjectFile } from "./project-file";
import { restoreTrack } from "./restore-track";
import { createSharedEffect } from "./shared-effects";
import { saveTrackGroup } from "./track-groups";
import {
  DEFAULT_AUDIO_CLIP_FIELDS,
  type AudioClip,
  type AudioTrack,
  type MidiClip,
  type MidiTrack,
  type Project,
  type ProjectPatch,
  type Track,
} from "./types";

const note = (id: string, pitch: number) => ({ id, pitch, startBeat: 0, durationBeats: 1, velocity: 90 });

const midiClip = (trackId: string): MidiClip => ({
  id: `${trackId}-clip`,
  trackId,
  name: trackId,
  startBeat: 0,
  durationBeats: 16,
  notes: [note(`${trackId}-note`, 40)],
  locked: false,
});

const LOOP: AudioClip = {
  ...DEFAULT_AUDIO_CLIP_FIELDS,
  id: "loop-clip",
  trackId: "loop",
  name: "Loop",
  startBeat: 16,
  durationBeats: 16,
  assetPath: "assets/loop.wav",
  locked: false,
};

const SONG: Project = {
  ...EMPTY_PROJECT,
  lengthBars: 16,
  tracks: [
    { ...createEmptyMidiTrack("Drums"), id: "drums", instrumentId: "drum-kit", clips: [midiClip("drums")] },
    { ...createEmptyMidiTrack("Bass"), id: "bass", instrumentId: "sub-bass", clips: [midiClip("bass")] },
    { ...createEmptyAudioTrack("Loop"), id: "loop", clips: [LOOP] },
  ],
};

const track = <T extends Track = MidiTrack>(song: Project, id: string) =>
  song.tracks.find((item) => item.id === id) as T;

const change = (song: Project, id: string, changes: Partial<MidiTrack> | Partial<AudioTrack>): Project => ({
  ...song,
  tracks: song.tracks.map((item) => (item.id === id ? ({ ...item, ...changes } as Track) : item)),
});

const setNotes = (trackId: string): ProjectPatch => ({
  type: "setMidiClipNotes",
  trackId,
  clipId: `${trackId}-clip`,
  notes: [note("new", 50)],
});

function restored(now: Project, trackId: string, then = SONG) {
  const result = restoreTrack(now, then, trackId);
  if ("problem" in result) throw new Error(result.problem);
  return result;
}

describe("restoreTrack", () => {
  it("restores the drums and keeps the new bass", () => {
    const now = applyPatches(SONG, [setNotes("drums"), setNotes("bass")]);
    const { project, isInOldKey } = restored(now, "drums");
    expect(track(project, "drums")).toEqual(track(SONG, "drums"));
    expect(track(project, "bass")).toBe(track(now, "bass"));
    expect(isInOldKey).toBe(false);
    expect(restoreTrack(project, SONG, "drums")).toEqual({ problem: "unchanged" });
  });

  it("says when there is nothing to go back to", () => {
    expect(restoreTrack(SONG, SONG, "drums")).toEqual({ problem: "unchanged" });
    expect(restoreTrack(SONG, { ...SONG, tracks: [] }, "drums")).toEqual({ problem: "missing" });
  });

  it("keeps audio takes made since, which can have cost money", () => {
    const take = { assetPath: "assets/new.wav", gain: 1, shiftBeats: 0 };
    const now = change(SONG, "loop", { clips: [addClipTake(LOOP, take)] });
    const { project } = restored(now, "loop");
    const [clip] = track<AudioTrack>(project, "loop").clips;
    expect(clip).toMatchObject({ assetPath: "assets/loop.wav", otherTakes: [{ ...take, number: 2 }] });
    expect(restoreTrack(project, SONG, "loop")).toEqual({ problem: "unchanged" });
    const [again] = track<AudioTrack>(selectTakeInProject(project, LOOP.id, 2), "loop").clips;
    expect(again).toMatchObject({ assetPath: "assets/new.wav", startBeat: 16, durationBeats: 16 });
  });

  it("keeps a new audio take that got the number of a removed one", () => {
    const take = (name: string) => ({ assetPath: `assets/${name}.wav`, gain: 1, shiftBeats: 0 });
    const two = addClipTake(LOOP, take("old"));
    const before = change(SONG, "loop", { clips: [two] });
    const now = change(SONG, "loop", { clips: [addClipTake(removeClipTakes(two, [2]), take("new"))] });
    const { project } = restored(now, "loop", before);
    const takes = clipTakes(track<AudioTrack>(project, "loop").clips[0]!);
    expect(takes.map(({ number, assetPath }) => [number, assetPath])).toEqual([
      [1, "assets/loop.wav"],
      [2, "assets/old.wav"],
      [3, "assets/new.wav"],
    ]);
    expect(restoreTrack(project, before, "loop")).toEqual({ problem: "unchanged" });
  });

  it("refuses rather than drop a take that has no room", () => {
    const take = (number: number) => ({ assetPath: `assets/${number}.wav`, gain: 1, shiftBeats: 0 });
    let full = LOOP;
    for (let number = 2; number <= 50; number += 1) full = addClipTake(full, take(number));
    const removed = Array.from({ length: 48 }, (_, index) => index + 2);
    const now = change(SONG, "loop", { clips: [addClipTake(removeClipTakes(full, removed), take(51))] });
    const before = change(SONG, "loop", { clips: [full] });
    expect(restoreTrack(now, before, "loop")).toEqual({ problem: "too-many-takes" });
    expect(restored(change(before, "loop", { volume: 0.1 }), "loop", before).project.tracks).toEqual(
      before.tracks,
    );
  });

  it("keeps rewritten notes as a take, unless a loop would cut them", () => {
    const [clip] = track(SONG, "drums").clips;
    const now = change(SONG, "drums", { clips: [addMidiClipTake(clip!, [note("new", 50)])] });
    expect(track(restored(now, "drums").project, "drums").clips[0]).toMatchObject({
      notes: clip!.notes,
      otherTakes: [{ number: 2 }],
    });
    const looped = change(SONG, "drums", { clips: [{ ...clip!, loopLengthBeats: 4 }] });
    expect(track(restored(now, "drums", looped).project, "drums").clips[0]!.otherTakes).toBeUndefined();
  });

  it("keeps a new MIDI take that got the number of a removed one, also after saving", () => {
    const two = addMidiClipTake(midiClip("drums"), [note("old", 50)]);
    const before = change(SONG, "drums", { clips: [two] });
    const retaken = addMidiClipTake(removeMidiClipTakes(two, [2]), [note("new", 60)]);
    const now = parseProjectFile(
      createProjectFile(change(SONG, "drums", { clips: [retaken] })),
    ).project;
    const takes = midiClipTakes(track(restored(now, "drums", before).project, "drums").clips[0]!);
    expect(takes.map(({ number, notes }) => [number, notes[0]!.id])).toEqual([
      [1, "drums-note"],
      [2, "old"],
      [3, "new"],
    ]);
  });

  it("keeps a new MIDI take that is the only one left, also after its clip was split and joined", () => {
    const two = addMidiClipTake(midiClip("drums"), [note("old", 50)]);
    const before = change(SONG, "drums", { clips: [two] });
    const retaken = addMidiClipTake(removeMidiClipTakes(two, [2]), [note("new", 60)]);
    const { left, right } = splitMidiClipAtBeat(removeMidiClipTakes(retaken, [1]), 8)!;
    const now = change(SONG, "drums", { clips: [joinMidiClips([left, right], 100)!] });
    const takes = midiClipTakes(track(restored(now, "drums", before).project, "drums").clips[0]!);
    expect(takes.map(({ number, notes }) => [number, notes[0]!.id])).toEqual([
      [1, "drums-note"],
      [2, "old"],
      [3, "new"],
    ]);
  });

  it("keeps a clip joined from an old and a new MIDI take, whichever comes first", () => {
    const two = addMidiClipTake(midiClip("drums"), [note("old", 50)]);
    const before = change(SONG, "drums", { clips: [two] });
    const { left, right } = splitMidiClipAtBeat(two, 8)!;
    const retake = (clip: MidiClip) =>
      addMidiClipTake(removeMidiClipTakes(clip, [2]), [{ ...note("new", 60), startBeat: clip.startBeat }]);
    for (const pieces of [[left, retake(right)], [retake(left), right]]) {
      for (const takes of [pieces, pieces.map((clip) => removeMidiClipTakes(clip, [1]))]) {
        const now = change(SONG, "drums", { clips: [joinMidiClips(takes, 100)!] });
        const [clip] = track(restored(now, "drums", before).project, "drums").clips;
        expect(midiClipTakes(clip!).at(-1)).toMatchObject({
          number: 3,
          notes: expect.arrayContaining([expect.objectContaining({ id: "new" })]),
        });
      }
    }
  });

  it("doesn't take an edited or split MIDI take for a new one", () => {
    const two = addMidiClipTake(midiClip("drums"), [note("old", 50)]);
    const before = change(SONG, "drums", { clips: [two] });
    const edited = applyPatches(before, [setNotes("drums")]);
    expect(track(restored(edited, "drums", before).project, "drums")).toEqual(track(before, "drums"));
    const { left, right } = splitMidiClipAtBeat(two, 8)!;
    const split = change(SONG, "drums", { clips: [left, right] });
    expect(track(restored(split, "drums", before).project, "drums")).toEqual(track(before, "drums"));
    const joined = change(SONG, "drums", { clips: [joinMidiClips([left, right], 100)!] });
    expect(track(joined, "drums").clips[0]!.take).toEqual(two.take);
  });

  it("gives audio the length it has at the song's tempo now", () => {
    const now = change(applyPatches(SONG, [{ type: "setTempo", tempo: SONG.tempo / 2 }]), "loop", {
      volume: 0.1,
    });
    const { project } = restored(now, "loop");
    expect(track<AudioTrack>(project, "loop").clips[0]).toMatchObject({ startBeat: 16, durationBeats: 8 });
    expect(track(project, "loop").volume).toBe(track(SONG, "loop").volume);
    const onlyTempo = applyPatches(SONG, [{ type: "setTempo", tempo: 90 }]);
    expect(restoreTrack(onlyTempo, SONG, "loop")).toEqual({ problem: "unchanged" });
    // Trimmed to half, then as long again at twice the tempo.
    const trimmed = change(SONG, "loop", { clips: [{ ...LOOP, durationBeats: 8 }] });
    const faster = applyPatches(trimmed, [{ type: "setTempo", tempo: SONG.tempo * 2 }]);
    expect(track<AudioTrack>(faster, "loop").clips[0]!.durationBeats).toBe(16);
    expect(track<AudioTrack>(restored(faster, "loop").project, "loop").clips[0]!.durationBeats).toBe(32);
  });

  it("refuses once bars have moved, also after saving and opening the song", () => {
    const arranged = applyPatches(SONG, [
      { type: "arrangeBars", idSeed: "x", pieces: [{ emptyBars: 2 }, { startBar: 0, endBar: 16 }] },
      setNotes("drums"),
    ]);
    const opened = parseProjectFile(JSON.parse(JSON.stringify(createProjectFile(arranged)))).project;
    for (const now of [arranged, opened]) {
      expect(restoreTrack(now, SONG, "drums")).toEqual({ problem: "bars-moved" });
    }
    const later = applyPatches(arranged, [setNotes("bass")]);
    expect(track(restored(later, "bass", opened).project, "bass")).toEqual(track(opened, "bass"));
  });

  it("refuses when a clip would play twice or be lost", () => {
    const clip = { ...track(SONG, "drums").clips[0]!, trackId: "bass" };
    const now = applyPatches(SONG, [
      { type: "relocateMidiClip", fromTrackId: "drums", toTrackId: "bass", clip },
    ]);
    expect(restoreTrack(now, SONG, "drums")).toEqual({ problem: "clips-moved" });
    expect(restoreTrack(now, SONG, "bass")).toEqual({ problem: "clips-moved" });
  });

  it("leaves locked music alone", () => {
    const edited = applyPatches(SONG, [setNotes("drums")]);
    const [clip] = track(edited, "drums").clips;
    expect(restoreTrack(change(edited, "drums", { locked: true }), SONG, "drums")).toEqual({
      problem: "locked",
    });
    expect(
      restoreTrack(change(edited, "drums", { clips: [{ ...clip!, locked: true }] }), SONG, "drums"),
    ).toEqual({ problem: "locked" });
    const lockedBefore = change(SONG, "drums", { clips: [{ ...midiClip("drums"), locked: true }] });
    const louder = change(lockedBefore, "drums", { volume: 0.1 });
    expect(track(restored(louder, "drums", lockedBefore).project, "drums")).toEqual(
      track(lockedBefore, "drums"),
    );
    // Locked audio follows the tempo too, and comes back just as it is.
    const lockedLoop = change(SONG, "loop", { clips: [{ ...LOOP, locked: true }] });
    const slower = applyPatches(lockedLoop, [{ type: "setTempo", tempo: SONG.tempo / 2 }]);
    expect(restored(change(slower, "loop", { volume: 0.1 }), "loop", lockedLoop).project.tracks).toEqual(
      slower.tracks,
    );
  });

  it("brings a deleted track back where it was, and makes room for it", () => {
    const now = { ...SONG, lengthBars: 2, tracks: [track(SONG, "drums"), track(SONG, "loop")] };
    const { project } = restored(now, "bass");
    expect(project.tracks.map(({ id }) => id)).toEqual(["drums", "bass", "loop"]);
    expect(project.lengthBars).toBe(4);
    const long = change(SONG, "bass", { clips: [{ ...midiClip("bass"), startBeat: 50_000 }] });
    expect(restored(now, "bass", long).project.lengthBars).toBe(10_000);
    const first = restored({ ...SONG, tracks: SONG.tracks.slice(1) }, "drums").project;
    expect(first.tracks[0]!.id).toBe("drums");
  });

  it("has no room for a track beyond the most a song can have", () => {
    const tracks = Array.from({ length: 256 }, (_, index) => ({
      ...createEmptyMidiTrack("More"),
      id: `more-${index}`,
    }));
    expect(restoreTrack({ ...SONG, tracks }, SONG, "bass")).toEqual({ problem: "too-many-tracks" });
  });

  it("leaves out a group and a shared effect that are gone, and keeps those that aren't", () => {
    const [reverb, delay] = [createSharedEffect("reverb", []), createSharedEffect("delay", [])];
    const before = saveTrackGroup(
      change({ ...SONG, sharedEffects: [reverb, delay] }, "drums", {
        sends: { [reverb.id]: 0.5, [delay.id]: 0.2 },
      }),
      { id: "band", name: "Band" },
      ["drums", "bass"],
    );
    const edited = applyPatches(before, [setNotes("drums")]);
    expect(track(restored(edited, "drums", before).project, "drums")).toEqual(track(before, "drums"));
    const without = {
      ...change(edited, "drums", { groupId: undefined, sends: {} }),
      groups: [],
      sharedEffects: [delay],
    };
    const { groupId, sends } = track(restored(without, "drums", before).project, "drums");
    expect(groupId).toBeUndefined();
    expect(sends).toEqual({ [delay.id]: 0.2 });
  });

  it("tells when notes come back in an old key, but not for drums", () => {
    const now = applyPatches({ ...SONG, key: "F" }, [setNotes("drums"), setNotes("bass")]);
    expect(restored(now, "bass").isInOldKey).toBe(true);
    expect(restored(now, "drums").isInOldKey).toBe(false);
  });

  it("no longer selects clips and notes that went", () => {
    const extra = { ...midiClip("drums"), id: "extra", startBeat: 16, notes: [note("extra-note", 60)] };
    const now: Project = {
      ...change(SONG, "drums", { clips: [midiClip("drums"), extra] }),
      selection: {
        trackIds: ["drums"],
        clipIds: ["extra", "drums-clip", "loop-clip"],
        noteIds: ["extra-note", "drums-note"],
        barRange: null,
      },
    };
    expect(restored(now, "drums").project.selection).toMatchObject({
      trackIds: ["drums"],
      clipIds: ["drums-clip", "loop-clip"],
      noteIds: ["drums-note"],
    });
  });
});

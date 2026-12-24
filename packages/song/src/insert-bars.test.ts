import { describe, expect, it } from "vitest";
import { EMPTY_PROJECT } from "./empty";
import { applyPatches, createEmptyAudioTrack, createEmptyMidiTrack } from "./helpers";
import { lockedAfterBar } from "./insert-bars";
import { createInitialStore, projectReducer } from "./store";
import { DEFAULT_AUDIO_CLIP_FIELDS, type AudioClip, type MidiClip, type Project } from "./types";

const insert = (overrides = {}) => ({
  type: "insertBars" as const,
  atBar: 4,
  bars: 2,
  idSeed: "x",
  splitsSection: false,
  ...overrides,
});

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

describe("insertBars", () => {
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

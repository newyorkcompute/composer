import { describe, expect, it } from "vitest";

import { executeChatTool } from "@/lib/agent/chat-tools";
import {
  createEmptyMidiTrack,
  DEMO_PROJECT,
  midiClipTakes,
  resolveProject,
  type MidiTrack,
  type Project,
  type ProjectStore,
} from "@composer/song";
import { createInitialStore, projectReducer } from "@composer/song/store";

const FOUR_BARS = { startBar: 4, endBar: 8 };

function setup(project: Partial<Project> = {}) {
  let store: ProjectStore = createInitialStore({
    ...DEMO_PROJECT,
    tracks: [],
    lengthBars: 32,
    ...project,
  });
  const run = (toolName: string, input: Record<string, unknown>) =>
    executeChatTool(toolName, input, {
      getStore: () => store,
      dispatch: (action) => {
        store = projectReducer(store, action);
      },
      getProjectGeneration: () => 0,
    });
  return {
    run,
    write: (input: Record<string, unknown>) =>
      run("writeMidi", {
        part: "Jazz chords",
        instrument: "electric-piano",
        barRange: FOUR_BARS,
        ...input,
      }),
    committed: () => store.committed,
    preview: () => resolveProject(store),
    apply: () => {
      store = projectReducer(store, { type: "APPLY_PREVIEW" });
    },
  };
}

function midiTracks(project: Project): MidiTrack[] {
  return project.tracks.filter((track): track is MidiTrack => track.kind === "midi");
}

describe("writeMidi", () => {
  it("previews the written notes on a new track with the chosen sound", async () => {
    const app = setup();
    const result = await app.write({ notes: "D3 F3 A3 C4@0:3 v70, G2@4:4" });

    expect(result).toMatchObject({
      status: "midi-added",
      noteCount: 5,
      track: { name: "Jazz chords", isNew: true },
    });
    expect(app.committed().tracks).toHaveLength(0);
    const [track] = midiTracks(app.preview());
    expect(track.instrumentId).toBe("electric-piano");
    expect(track.clips[0]).toMatchObject({ startBeat: 16, durationBeats: 16 });
    // Notes are written from the start of the part, and stored from the start of the song.
    expect(track.clips[0].notes.map((note) => note.startBeat)).toEqual([16, 16, 16, 16, 20]);
  });

  it("shortens a name that is too long for a track", async () => {
    const app = setup();
    await app.write({ notes: "C3@0:4", part: "Chords ".repeat(20) });
    expect(midiTracks(app.preview())[0].name).toBe("Chords Chords Chords");
  });

  it("repeats a short pattern over the bars", async () => {
    const app = setup();
    await app.write({ notes: "C2@0:0.25, D2@2:0.25", patternBars: 1 });
    expect(midiTracks(app.preview())[0].clips[0].notes).toHaveLength(8);
  });

  it("adds nothing when a note is wrong, and says which", async () => {
    const app = setup();
    expect(await app.write({ notes: "C3@0:1, H3@1:1" })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/"H3".*Nothing was added/),
    });
    expect(app.preview().tracks).toHaveLength(0);
  });

  it("puts several parts of one turn in the same preview", async () => {
    const app = setup();
    await app.write({ notes: "C2@0:1", part: "Drums", instrument: "drum-kit" });
    await app.write({ notes: "C2@0:1", part: "Bass", instrument: "sub-bass" });
    app.apply();
    expect(midiTracks(app.committed()).map((track) => track.name)).toEqual(["Drums", "Bass"]);
  });

  it("rewrites a clip in place, also one that is still a preview", async () => {
    const app = setup();
    const first = (await app.write({ notes: "C3@0:4" })) as { track: { id: string } };
    const trackId = first.track.id;
    await app.write({ notes: "D3@0:4", trackId });
    app.apply();
    await app.write({ notes: "E3@0:4", trackId });
    app.apply();

    const [track] = midiTracks(app.committed());
    expect(track.clips).toHaveLength(1);
    expect(track.clips[0].notes.map((note) => note.pitch)).toEqual([52]);
  });

  it("keeps the version from an earlier turn as a take, which switchTake plays again", async () => {
    const app = setup();
    const { track } = (await app.write({ notes: "C3@0:4" })) as { track: { id: string } };
    app.apply();
    const [first] = midiTracks(app.committed())[0].clips;
    const again = await app.write({ notes: "E3@0:4", trackId: track.id, part: "Other name" });
    expect(again).toMatchObject({ status: "midi-added", takeNumber: 2 });
    // Written again in the same turn, it replaces the one that nobody heard.
    const fixed = await app.write({ notes: "F3@0:4", trackId: track.id });
    expect(fixed).toMatchObject({ status: "midi-added", takeNumber: 2 });
    app.apply();

    const [second] = midiTracks(app.committed())[0].clips;
    expect(second).toMatchObject({ id: first.id, name: first.name, take: { number: 2 } });
    expect(midiClipTakes(second).map(({ notes }) => notes.map(({ pitch }) => pitch))).toEqual([[48], [53]]);
    expect(await app.run("switchTake", { clipId: first.id, takeNumber: 1 })).toMatchObject({ ok: true });
    expect(midiTracks(app.committed())[0].clips[0].notes[0].pitch).toBe(48);
  });

  it("changes nothing when a looped version has too many notes to keep", async () => {
    const track = createEmptyMidiTrack("Keys");
    const notes = Array.from({ length: 200 }, (_, index) => ({
      id: `note-${index}`,
      pitch: 60,
      startBeat: 16,
      durationBeats: 0.1,
      velocity: 90,
    }));
    const clip = {
      id: "loop",
      trackId: track.id,
      name: "Loop",
      startBeat: 16,
      durationBeats: 16,
      loopLengthBeats: 0.25,
      locked: false,
      notes,
    };
    const app = setup({ tracks: [{ ...track, clips: [clip] }] });
    expect(await app.write({ notes: "C3@0:4", trackId: track.id })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/repeats too many notes/),
    });
    expect(midiTracks(app.preview())[0].clips).toEqual([clip]);
  });

  it("does not stack a part on notes that are already there", async () => {
    const app = setup();
    const { track } = (await app.write({ notes: "C3@0:4" })) as { track: { id: string } };
    app.apply();
    expect(
      await app.write({ notes: "D3@0:4", trackId: track.id, barRange: { startBar: 6, endBar: 10 } }),
    ).toMatchObject({ ok: false, error: expect.stringMatching(/already has notes.*4–8/) });
  });

  it("leaves a locked clip alone", async () => {
    const track = createEmptyMidiTrack("Keys");
    const clip = {
      id: "locked",
      trackId: track.id,
      name: "Final take",
      startBeat: 16,
      durationBeats: 16,
      locked: true,
      notes: [],
    };
    const app = setup({ tracks: [{ ...track, clips: [clip] }] });
    expect(await app.write({ notes: "C3@0:4", trackId: track.id })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/"Final take" is locked/),
    });
    expect(midiTracks(app.preview())[0].clips).toEqual([clip]);
  });

  it("uses an empty MIDI track the user already has", async () => {
    const empty = createEmptyMidiTrack("My keys");
    const app = setup({ tracks: [empty] });
    expect(await app.write({ notes: "C3@0:4", trackId: empty.id })).toMatchObject({
      track: { id: empty.id, isNew: false },
    });
    expect(app.preview().tracks).toHaveLength(1);
  });

  it("makes room for a part that runs past the end of the project", async () => {
    const app = setup({ lengthBars: 8 });
    await app.write({ notes: "C3@0:4", barRange: { startBar: 8, endBar: 16 } });
    app.apply();
    expect(app.committed().lengthBars).toBe(16);
  });

  it.each([
    [{ trackId: "missing" }, /no MIDI track with that id/],
    [{ barRange: { startBar: 40, endBar: 44 } }, /must start inside the project/],
    [{ barRange: { startBar: 0, endBar: 500 } }, /up to 128 bars/],
  ])("refuses %o", async (input, message) => {
    expect(await setup().write({ notes: "C3@0:1", ...input })).toMatchObject({
      ok: false,
      error: expect.stringMatching(message),
    });
  });
});

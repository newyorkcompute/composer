import { describe, expect, it, vi } from "vitest";
import { DEMO_PROJECT, type MidiTrack, type Project } from "@composer/song";
import { createInitialStore } from "@composer/song/store";
import { executeChatTool } from "./chat-tools";
import { buildMidiExcerptResult } from "./midi-excerpt";

describe("buildMidiExcerptResult", () => {
  it("includes expanded notes from looped MIDI clips", () => {
    const firstTrack = DEMO_PROJECT.tracks[0] as MidiTrack;
    const project: Project = {
      ...DEMO_PROJECT,
      selection: {
        ...DEMO_PROJECT.selection,
        trackIds: ["trk-drums"],
        barRange: { startBar: 0, endBar: 2 },
      },
      tracks: [
        {
          ...firstTrack,
          clips: [
            {
              id: "clip-looped-excerpt",
              trackId: "trk-drums",
              name: "Looped Excerpt",
              startBeat: 0,
              durationBeats: 8,
              loopLengthBeats: 4,
              locked: false,
              notes: [
                { id: "n-loop", pitch: 60, startBeat: 0, durationBeats: 1, velocity: 100 },
              ],
            },
          ],
        },
        ...DEMO_PROJECT.tracks.slice(1),
      ],
    };

    const excerpt = buildMidiExcerptResult(project, { startBar: 0, endBar: 2 }).tracks;
    const drums = excerpt.find((track) => track.id === "trk-drums");

    expect(drums?.notes.map((note) => note.startBeat)).toEqual([0, 4]);
  });
});

describe("getMidiNotes", () => {
  const track = DEMO_PROJECT.tracks[0] as MidiTrack;
  const clip = {
    ...track.clips[0]!,
    id: "clip-late",
    trackId: "trk-keys",
    startBeat: 80,
    durationBeats: 4,
    loopLengthBeats: undefined,
    notes: [{ id: "n", pitch: 60, startBeat: 81, durationBeats: 1, velocity: 100 }],
  };
  const store = createInitialStore({
    ...DEMO_PROJECT,
    selection: { ...DEMO_PROJECT.selection, trackIds: [], clipIds: [], barRange: null },
    tracks: [{ ...track, id: "trk-keys", name: "Keys", clips: [clip] }],
  });
  const deps = { getStore: () => store, dispatch: vi.fn(), getProjectGeneration: () => 0 };

  it.each([{ clipId: "clip-late" }, { trackId: "trk-keys" }])(
    "finds the notes of %o outside the first bars",
    async (input) => {
      const { tracks } = (await executeChatTool("getMidiNotes", input, deps)) as unknown as {
        tracks: { notes: { startBeat: number }[] }[];
      };
      expect(tracks[0]?.notes.map(({ startBeat }) => startBeat)).toEqual([81]);
    },
  );
});

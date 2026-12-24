import { describe, expect, it } from "vitest";
import { DEMO_PROJECT, type MidiTrack, type Project } from "@composer/song";
import { buildMidiExcerpt } from "./midi-excerpt";

describe("buildMidiExcerpt", () => {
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

    const excerpt = buildMidiExcerpt(project, { startBar: 0, endBar: 2 });
    const drums = excerpt.find((track) => track.id === "trk-drums");

    expect(drums?.notes.map((note) => note.startBeat)).toEqual([0, 4]);
  });
});

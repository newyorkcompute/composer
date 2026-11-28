import { describe, expect, it } from "vitest";
import { createNoteId } from "@/lib/project";
import { clipNotesToScoreModel } from "./midi-to-score";

describe("midi-to-score", () => {
  const baseOptions = {
    clipStartBeat: 0,
    clipDurationBeats: 8,
    key: "C" as const,
    scale: "major" as const,
    beatsPerBar: 4,
    beatUnit: 4,
  };

  it("groups simultaneous notes as chords and inserts rests", () => {
    const model = clipNotesToScoreModel(
      [
        {
          id: createNoteId("t"),
          pitch: 60,
          startBeat: 1,
          durationBeats: 1,
          velocity: 100,
        },
        {
          id: createNoteId("t"),
          pitch: 64,
          startBeat: 1,
          durationBeats: 1,
          velocity: 100,
        },
      ],
      baseOptions,
    );

    const notes = model.measures.flatMap((m) =>
      m.events.filter((e) => e.kind === "note"),
    );
    expect(notes).toHaveLength(1);
    expect(notes[0].kind === "note" && notes[0].pitches).toEqual([60, 64]);
    expect(model.measures[0].events[0].kind).toBe("rest");
  });

  it("splits long notes across measures with shared note ids", () => {
    const id = createNoteId("t");
    const model = clipNotesToScoreModel(
      [
        {
          id,
          pitch: 48,
          startBeat: 3,
          durationBeats: 3,
          velocity: 90,
        },
      ],
      { ...baseOptions, clef: "bass" },
    );

    const noteEvents = model.measures
      .flatMap((m) => m.events)
      .filter((e) => e.kind === "note");
    expect(noteEvents).toHaveLength(2);
    expect(noteEvents.every((e) => e.kind === "note" && e.noteIds[0] === id)).toBe(
      true,
    );
    expect(model.clef).toBe("bass");
  });
});
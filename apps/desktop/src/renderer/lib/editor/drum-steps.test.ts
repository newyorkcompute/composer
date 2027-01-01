import { applyPatches, createEmptyMidiTrack, DEMO_PROJECT, sourceDurationForMidiClip, type MidiClip, type MidiNote, type MidiTrack } from "@composer/song";
import { describe, expect, it } from "vitest";
import {
  beatFits,
  beatLengthPatches,
  clampStepVelocity,
  drumKitOfTrack,
  drumRows,
  editSteps,
  fillRow,
  freeBarFrom,
  playingStep,
  rowVelocities,
  stepGrid,
  stepOfHit,
  stepsPerBarAndBeat,
  swingOfNotes,
  withSwing,
  type DrumRow,
} from "./drum-steps";
import { STARTER_BEATS, starterBeatNotes } from "./starter-beats";

const KICK: DrumRow = { pitch: 36, pitches: [36, 35], name: "Kick", isExtra: false };

function note(pitch: number, startBeat: number, velocity = 100): MidiNote {
  return { id: `${pitch}@${startBeat}`, pitch, startBeat, durationBeats: 0.25, velocity };
}

/** One bar that starts at bar 2. */
function clipOf(notes: readonly MidiNote[], more: Partial<MidiClip> = {}): MidiClip {
  return { id: "clip", trackId: "trk", name: "Beat", startBeat: 4, durationBeats: 4, notes, locked: false, ...more };
}

function drumTrack(more: Partial<MidiTrack> = {}): MidiTrack {
  return { ...createEmptyMidiTrack("Drums"), id: "trk", instrumentId: "studio-kit", ...more };
}

const stepsOf = (notes: readonly MidiNote[], clip: MidiClip, swing = 0) => [
  ...rowVelocities(notes, KICK, stepGrid(clip, swing)).keys(),
];

const project = { ...DEMO_PROJECT, tracks: [drumTrack()], lengthBars: 4 };
const resized = (clip: MidiClip, lengthBeats: number) => {
  const before = { ...project, tracks: [drumTrack({ clips: [clip] })] };
  const after = applyPatches(before, beatLengthPatches(before, clip, lengthBeats));
  return { lengthBars: after.lengthBars, clip: (after.tracks[0] as MidiTrack).clips[0]! };
};

describe("rows", () => {
  it("has the usual drums first and keeps the others for later", () => {
    const rows = drumRows(drumTrack(), "studio-kit", []);
    expect(rows.filter((row) => !row.isExtra).map((row) => row.name)).toEqual([
      "Kick", "Snare", "Clap", "Hat", "Open hat", "Low tom", "High tom", "Crash",
    ]);
    expect(rows.filter((row) => row.isExtra).map((row) => row.name)).toEqual([
      "Mid tom", "Side stick", "Ride", "Cowbell",
    ]);
  });

  it("shows every note of the clip in exactly one row, in every kit", () => {
    const notes = Array.from({ length: 128 }, (_, pitch) => ({ pitch }));
    for (const kit of ["drum-kit", "studio-kit", "808-kit"] as const) {
      const covered = drumRows(drumTrack({ instrumentId: kit }), kit, notes).flatMap((row) => row.pitches);
      expect(covered.toSorted((a, b) => a - b)).toEqual(notes.map(({ pitch }) => pitch));
    }
  });

  it("names a pad after the sound that the user put on it", () => {
    const samples = [
      { pitch: 36, name: "My kick", assetPath: "a.wav" },
      { pitch: 60, name: "Vox", assetPath: "b.wav" },
    ] as unknown as MidiTrack["samples"];
    const rows = drumRows(drumTrack({ samples }), "studio-kit", [{ pitch: 35 }]);
    expect(rows[0]).toMatchObject({ pitch: 36, pitches: [36], name: "My kick" });
    expect(rows.find((row) => row.name === "Vox")).toMatchObject({ pitch: 60, isExtra: false });
    // The kit's own second kick still plays, so it still shows.
    expect(rows.find((row) => row.pitch === 35)?.name).toBe("Kick");
  });

  it("is only for tracks that play a drum kit", () => {
    expect(drumKitOfTrack(drumTrack())).toBe("studio-kit");
    expect(drumKitOfTrack(drumTrack({ instrumentId: "piano", name: "Keys" }))).toBeNull();
    expect(drumKitOfTrack(drumTrack({ plugin: { name: "Serum" } as never }))).toBeNull();
    expect(drumKitOfTrack(null)).toBeNull();
  });
});

describe("steps", () => {
  it("shows notes on the nearest step and leaves out what the clip doesn't play", () => {
    const clip = clipOf([], { durationBeats: 8, loopLengthBeats: 4 });
    const notes = [note(36, 4), note(35, 4.98), note(36, 7.99), note(36, 8), note(36, 3.9), note(38, 5)];
    expect(stepsOf(notes, clip)).toEqual([0, 4, 15]);
  });

  it("shows the loudest of several hits in a step", () => {
    const notes = [note(36, 4, 40), note(36, 4.06, 90)];
    expect(rowVelocities(notes, KICK, stepGrid(clipOf(notes), 0)).get(0)).toBe(90);
  });

  it("draws only on empty steps, with the swing of the beat", () => {
    const clip = clipOf([note(36, 4, 30)]);
    const edited = editSteps(clip.notes, { row: KICK, steps: [0, 1], kind: "draw", velocity: 95 }, stepGrid(clip, 1));
    expect(edited.map(({ startBeat, velocity }) => [startBeat, velocity])).toEqual([
      [4, 30],
      [4 + 1 / 3, 95],
    ]);
  });

  it("keeps the last hit inside the clip", () => {
    const clip = clipOf([]);
    const [hit] = editSteps([], { row: KICK, steps: [15], kind: "draw", velocity: 95 }, stepGrid(clip, 1));
    expect(hit!.startBeat + hit!.durationBeats).toBeCloseTo(8);
  });

  it("erases and sets loudness in its own row only, and keeps the timing", () => {
    const notes = [note(36, 4.03), note(38, 4)];
    const grid = stepGrid(clipOf(notes), 0);
    const softer = editSteps(notes, { row: KICK, steps: [0], kind: "loudness", velocity: 20 }, grid);
    expect(softer.map(({ startBeat, velocity }) => [startBeat, velocity])).toEqual([[4.03, 20], [4, 100]]);
    expect(editSteps(notes, { row: KICK, steps: [0], kind: "erase", velocity: 0 }, grid)).toEqual([notes[1]]);
  });

  it("fills and clears a row", () => {
    const clip = clipOf([note(36, 4.25), note(38, 4)]);
    const filled = fillRow(clip.notes, KICK, 4, stepGrid(clip, 0));
    expect(stepsOf(filled, clip)).toEqual([0, 4, 8, 12]);
    expect(fillRow(filled, KICK, null, stepGrid(clip, 0)).map(({ pitch }) => pitch)).toEqual([38]);
  });

  it("never makes a hit so soft that its step looks empty", () => {
    expect(clampStepVelocity(-50)).toBe(13);
    expect(clampStepVelocity(95)).toBe(95);
    expect(clampStepVelocity(300)).toBe(127);
  });

  it("counts steps in other time signatures", () => {
    expect(stepsPerBarAndBeat({ beatsPerBar: 4, beatUnit: 4 })).toEqual({ bar: 16, beat: 4 });
    expect(stepsPerBarAndBeat({ beatsPerBar: 6, beatUnit: 8 })).toEqual({ bar: 12, beat: 2 });
  });
});

describe("swing", () => {
  it("is read from the off-beat hits", () => {
    const at = (beats: readonly number[]) => {
      const notes = beats.map((beat) => note(42, 4 + beat));
      return swingOfNotes(notes, stepGrid(clipOf(notes), 0));
    };
    expect(at([0, 0.5])).toBeNull();
    expect(at([0, 0.25])).toBe(0);
    expect(at([0.25 + 1 / 12, 0.75 + 1 / 12])).toBe(1);
  });

  it("moves only the off-beat hits and comes back exactly", () => {
    const notes = [note(42, 4), note(42, 4.26), note(42, 4.5)];
    const clip = clipOf(notes);
    const swung = withSwing(notes, stepGrid(clip, 0), 0.6);
    expect(swung.map(({ startBeat }) => startBeat)).toEqual([4, 4.31, 4.5]);
    const back = withSwing(swung, stepGrid(clip, 0.6), 0);
    expect(back[1]!.startBeat).toBeCloseTo(4.26);
  });
});

describe("a clip that doesn't fit the grid", () => {
  it("keeps a swung hit on a last step that is cut short", () => {
    const clip = clipOf([], { durationBeats: 3.8 });
    const grid = stepGrid(clip, 1);
    const edit = { row: KICK, steps: [15], velocity: 95 };
    const notes = editSteps([], { ...edit, kind: "draw" }, grid);
    expect(notes[0]!.startBeat + notes[0]!.durationBeats).toBeLessThanOrEqual(7.8);
    expect(notes[0]!.durationBeats).toBeGreaterThan(0.01);
    expect(stepsOf(notes, clip, 1)).toEqual([15]);
    expect(editSteps(notes, { ...edit, kind: "erase" }, grid)).toEqual([]);
  });

  it("doesn't swing a late last hit out of the beat", () => {
    const notes = [note(36, 4.25), note(36, 4.75), note(36, 7.9)];
    const clip = clipOf(notes);
    const swung = withSwing(notes, stepGrid(clip, 0), 1);
    expect(stepsOf(swung, clip, 1)).toEqual([1, 3, 15]);
    expect(stepsOf(withSwing(swung, stepGrid(clip, 1), 0), clip)).toEqual([1, 3, 15]);
  });

  it("shows the part that repeats when it starts later than the clip", () => {
    const clip = clipOf([note(36, 5), note(36, 8), note(36, 10)], {
      durationBeats: 16,
      loopOffsetBeats: 4,
      loopLengthBeats: 4,
    });
    expect(stepsOf(clip.notes, clip)).toEqual([0, 8]);
    const { clip: longer } = resized(clip, 8);
    expect(longer.notes.map(({ startBeat }) => startBeat)).toEqual([8, 10, 12, 14]);
    expect(stepsOf(longer.notes, longer)).toEqual([0, 8, 16, 24]);
  });
});

describe("length of a beat", () => {
  it("repeats a shorter beat in a longer one", () => {
    const { clip } = resized(clipOf([note(36, 4), note(36, 6)]), 8);
    expect(clip.durationBeats).toBe(8);
    expect(clip.notes.map(({ startBeat }) => startBeat)).toEqual([4, 6, 8, 10]);
    expect(new Set(clip.notes.map(({ id }) => id)).size).toBe(4);
  });

  it("repeats an imported beat that stops before the bar does on the bar line", () => {
    const { clip } = resized(clipOf([note(36, 4)], { durationBeats: 7.75 }), 16);
    expect(clip.notes.map(({ startBeat }) => startBeat)).toEqual([4, 12]);
  });

  it("loops a shorter beat to the end of the clip", () => {
    const { clip } = resized(clipOf([note(36, 4), note(36, 9)], { durationBeats: 8 }), 4);
    expect(clip.durationBeats).toBe(8);
    expect(sourceDurationForMidiClip(clip)).toBe(4);
    expect(clip.notes.map(({ startBeat }) => startBeat)).toEqual([4]);
  });

  it("makes the song long enough", () => {
    expect(resized(clipOf([], { startBeat: 12 }), 16).lengthBars).toBe(7);
  });
});

describe("starter beats", () => {
  it("only use drums that have a row, and come back with their own swing", () => {
    for (const kit of ["drum-kit", "studio-kit"] as const) {
      const names = drumRows(drumTrack({ instrumentId: kit }), kit, []).flatMap((row) => row.pitches);
      for (const beat of STARTER_BEATS) {
        const { notes, lengthBeats } = starterBeatNotes(beat, kit, 4, 16);
        expect(lengthBeats).toBe(beat.bars * 4);
        expect(names).toEqual(expect.arrayContaining(notes.map(({ pitch }) => pitch)));
        const swing = swingOfNotes(notes, stepGrid(clipOf(notes, { durationBeats: lengthBeats }), 0));
        expect(swing ?? 0).toBeCloseTo(beat.swing);
      }
    }
  });
});

it("finds the playing step in every repeat of the clip", () => {
  const at = (beat: number) => playingStep(beat, { startBeat: 4, lengthBeats: 4 }, 12);
  expect([3.9, 4, 4.3, 8.25, 11.99, 12].map(at)).toEqual([null, 0, 1, 1, 15, null]);
});

it("only fits a beat that ends before the next clip", () => {
  const clip = clipOf([]);
  expect(beatFits([clip, { startBeat: 12 }], clip, 8)).toBe(true);
  expect(beatFits([clip, { startBeat: 12 }], clip, 16)).toBe(false);
  expect(beatFits([clip], clip, 16)).toBe(true);
  // An overlap that is already there stays as it is.
  expect(beatFits([clip, { startBeat: 6 }], clip, 4)).toBe(true);
});

it("puts a new beat on the first free bars from the playhead", () => {
  const clips = [
    { startBeat: 8, durationBeats: 5 },
    { startBeat: 0, durationBeats: 4 },
  ];
  expect(freeBarFrom([], 6, 8, 4)).toBe(4);
  expect(freeBarFrom(clips, 1, 8, 4)).toBe(16);
  expect(freeBarFrom(clips, 1, 4, 4)).toBe(4);
});

describe("stepOfHit", () => {
  it("takes a hit right before an odd-length beat starts over as its first step", () => {
    const clip = clipOf([], { durationBeats: 12.125, loopLengthBeats: 6.0625 });
    const hit = stepOfHit(4 + 6.05, clip, stepGrid(clip, 0));
    expect(hit?.step).toBe(0);
    expect(hit?.beatsUntil).toBeCloseTo(0.0125);
    expect(stepOfHit(4 + 6.01, clip, stepGrid(clip, 0))?.step).toBe(24);
  });
});

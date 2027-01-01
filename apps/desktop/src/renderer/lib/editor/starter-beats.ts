import type { MidiNote } from "@composer/song";
import type { DrumKitId } from "@composer/song/instruments";
import { editSteps, STEP_BEATS, type StepGrid } from "./drum-steps";

const STEPS_PER_PATTERN_BAR = 16;
/** One character for each step: hard, normal or soft. */
const VELOCITIES: Record<string, number> = { X: 127, x: 95, o: 51 };

export type StarterBeat = {
  name: string;
  bars: number;
  swing: number;
  /** By pitch. */
  hits: Readonly<Record<number, string>>;
};

const KICK = 36;
const SIDE_STICK = 37;
const SNARE = 38;
const CLAP = 39;
const LOW_TOM = 41;
const HAT = 42;
const OPEN_HAT = 46;
const CRASH = 49;

export const STARTER_BEATS: readonly StarterBeat[] = [
  {
    name: "Boom bap",
    bars: 2,
    swing: 0.45,
    hits: {
      [KICK]: "X......x..X.....X..x......X.....",
      [SNARE]: "....X.......X..o....X..o....X...",
      [HAT]: "x.o.x.o.x.o.x.o.x.o.x.o.x.o.x...",
      [OPEN_HAT]: "..............................x.",
    },
  },
  {
    name: "House",
    bars: 1,
    swing: 0,
    hits: {
      [KICK]: "X...X...X...X...",
      [CLAP]: "....x.......x...",
      [HAT]: "o.o.o.o.o.o.o.oo",
      [OPEN_HAT]: "..x...x...x...x.",
    },
  },
  {
    name: "Trap",
    bars: 2,
    swing: 0,
    hits: {
      [KICK]: "X.....x...x.....X..x......x.....",
      [CLAP]: "........X...............X.......",
      [HAT]: "x.o.x.o.xoxox.o.x.o.xxx.x.o.xoxo",
      [OPEN_HAT]: "..............x.................",
    },
  },
  {
    name: "Rock",
    bars: 2,
    swing: 0,
    hits: {
      [KICK]: "X.......X.x.....X......xX.......",
      [SNARE]: "....X.......X.......X.......X.xx",
      [HAT]: "X.x.X.x.X.x.X.x.X.x.X.x.X.x.....",
      [CRASH]: "x...............................",
      [LOW_TOM]: "..............................x.",
    },
  },
  {
    name: "Bossa nova",
    bars: 2,
    swing: 0,
    hits: {
      [KICK]: "x..ox..ox..ox..ox..ox..ox..ox..o",
      [SIDE_STICK]: "x..x..x...x..x..x..x..x...x..x..",
      [HAT]: "ooxoooxoooxoooxoooxoooxoooxoooxo",
    },
  },
];

/** What the Basic Kit plays for the drums that it lacks. */
const BASIC_KIT_STAND_INS = new Map([
  [SIDE_STICK, SNARE],
  [CRASH, OPEN_HAT],
]);

/** The beat's notes from the start of a clip. A bar that isn't 16 steps long cuts or repeats the pattern. */
export function starterBeatNotes(
  beat: StarterBeat,
  kit: DrumKitId,
  startBeat: number,
  stepsPerBar: number,
): { notes: MidiNote[]; lengthBeats: number } {
  const stepCount = beat.bars * stepsPerBar;
  const lengthBeats = stepCount * STEP_BEATS;
  const grid: StepGrid = { startBeat, lengthBeats, stepCount, swing: beat.swing };
  let notes: MidiNote[] = [];
  for (const [key, pattern] of Object.entries(beat.hits)) {
    const drum = Number(key);
    const pitch = (kit === "drum-kit" ? BASIC_KIT_STAND_INS.get(drum) : null) ?? drum;
    for (let step = 0; step < stepCount; step += 1) {
      const bar = Math.floor(step / stepsPerBar);
      const inBar = (step % stepsPerBar) % STEPS_PER_PATTERN_BAR;
      const velocity = VELOCITIES[pattern[bar * STEPS_PER_PATTERN_BAR + inBar] ?? ""];
      if (!velocity) continue;
      const row = { pitch, pitches: [pitch] };
      notes = editSteps(notes, { row, steps: [step], kind: "draw", velocity }, grid);
    }
  }
  return { notes, lengthBeats };
}

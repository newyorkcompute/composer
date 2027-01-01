import type { Recipe, RecipeKnob } from "./recipes";

const percent = (id: string, name: string, value: number): RecipeKnob => ({ id, name, min: 0, max: 1, value, unit: "%" });

/** Recipes for tests. Between them, they use most blocks. */
export const TEST_RECIPES = {
  /** An echo whose tape runs unevenly, with dust on it. */
  tape: {
    name: "Dusty Tape",
    knobs: [
      { id: "time", name: "Time", min: 0.25, max: 1, value: 0.75, unit: "beats", choices: [0.25, 0.5, 0.75, 1] },
      percent("repeats", "Repeats", 0.55),
      percent("wobble", "Wobble", 0.45),
      percent("dust", "Dust", 0.4),
      percent("mix", "Mix", 0.42),
    ],
    blocks: [
      { id: "slow", block: "lfo", rate: 0.7, shape: "drift" },
      { id: "slowWobble", block: "multiply", a: "slow", b: { knob: "wobble", from: 0, to: 0.0065 } },
      { id: "fast", block: "lfo", rate: 6.3, shape: "sine" },
      { id: "fastWobble", block: "multiply", a: "fast", b: { knob: "wobble", from: 0, to: 0.00045 } },
      { id: "wobbling", block: "add", a: "slowWobble", b: "fastWobble" },
      { id: "steady", block: "beats", in: { knob: "time" } },
      { id: "time", block: "add", a: "steady", b: "wobbling" },
      { id: "echo", block: "read", line: "tape", seconds: "time" },
      { id: "dull", block: "lowpass", in: "echo", hz: { knob: "dust", from: 6500, to: 1900, curve: "even" } },
      { id: "thin", block: "highpass", in: "dull", hz: 170 },
      { id: "warm", block: "saturate", in: "thin", drive: 1.7, lean: 0.15 },
      { id: "back", block: "multiply", a: "warm", b: { knob: "repeats", from: 0, to: 0.92 } },
      { id: "fed", block: "add", a: "in", b: "back" },
      { id: "tape", block: "write", line: "tape", in: "fed" },
      { id: "grain", block: "noise" },
      { id: "specks", block: "range", in: "grain", times: 700, plus: -699.3, low: 0, high: 1 },
      { id: "crackle", block: "bandpass", in: "specks", hz: 2600, peak: 0.5 },
      { id: "dusty", block: "multiply", a: "crackle", b: { knob: "dust", from: 0, to: 0.55 } },
      { id: "wet", block: "add", a: "warm", b: "dusty" },
      { id: "out", block: "mix", a: "in", b: "wet", amount: { knob: "mix" } },
    ],
    output: "out",
    level: 1.38,
  },
  /** Dirty highs over clean lows, with one knob. */
  dirt: {
    name: "Drum Dirt",
    knobs: [percent("dirt", "Dirt", 0.55)],
    blocks: [
      { id: "low", block: "lowpass", in: "in", hz: 110 },
      { id: "rest", block: "highpass", in: "in", hz: 110 },
      { id: "driven", block: "saturate", in: "rest", drive: { knob: "dirt", from: 1, to: 42, curve: "even" }, lean: 0.25 },
      { id: "crushed", block: "crush", in: "driven", bits: { knob: "dirt", from: 14, to: 4.2 } },
      { id: "held", block: "hold", in: "crushed", hz: { knob: "dirt", from: 44_000, to: 9000, curve: "even" } },
      { id: "quiet", block: "gain", in: "held", db: -3 },
      { id: "out", block: "add", a: "low", b: "quiet" },
    ],
    output: "out",
    level: 1.2,
  },
  /** Two halls in a row, the second an octave up. */
  choir: {
    name: "Ghost Choir",
    knobs: [percent("size", "Size", 0.6), percent("glow", "Glow", 0.5), percent("haunt", "Haunt", 0.45)],
    blocks: [
      { id: "airy", block: "highpass", in: "in", hz: 220 },
      { id: "sent", block: "multiply", a: "airy", b: { knob: "size", from: 0.9, to: 0.34, curve: "even" } },
      { id: "hall", block: "reverb", in: "sent", keep: { knob: "size", from: 0.55, to: 0.965 }, size: 1.25, bright: 0.6 },
      { id: "octave", block: "pitch", in: "hall", times: 2 },
      { id: "far", block: "reverb", in: "octave", keep: 0.86, size: 1.7, bright: 0.55 },
      { id: "glowing", block: "multiply", a: "far", b: { knob: "glow", from: 0, to: 3.4 } },
      { id: "both", block: "add", a: "hall", b: "glowing" },
      { id: "wet", block: "width", in: "both", amount: 1.4 },
      { id: "out", block: "mix", a: "in", b: "wet", amount: { knob: "haunt", from: 0, to: 0.9 } },
    ],
    output: "out",
    level: 1.6,
  },
  /** Dips and darkens on every beat. */
  tide: {
    name: "Tide",
    knobs: [
      { id: "speed", name: "Speed", min: 1, max: 8, value: 2, unit: "", choices: [1, 2, 4, 8] },
      percent("pull", "Pull", 0.8),
      { id: "deep", name: "Underwater", min: 500, max: 16_000, value: 4000, unit: "Hz" },
    ],
    blocks: [
      { id: "beat", block: "lfo", rate: { knob: "speed" }, shape: "ramp", per: "beat", spread: 0.5 },
      { id: "rise", block: "range", in: "beat", times: 0.78, plus: 0.5, low: 0, high: 1 },
      { id: "dip", block: "mix", a: 1, b: "rise", amount: { knob: "pull" } },
      { id: "pumped", block: "multiply", a: "in", b: "dip" },
      { id: "open", block: "multiply", a: "dip", b: { knob: "deep" } },
      { id: "cutoff", block: "add", a: "open", b: 160 },
      { id: "out", block: "lowpass", in: "pumped", hz: "cutoff", peak: 0.35 },
    ],
    output: "out",
    level: 1.48,
  },
  /** An echo that jumps from side to side, and ducks under the sound itself. */
  bounce: {
    name: "Bounce",
    knobs: [percent("repeats", "Repeats", 0.6)],
    blocks: [
      { id: "echo", block: "read", line: "sides", seconds: 0.2 },
      { id: "other", block: "swap", in: "echo" },
      { id: "back", block: "multiply", a: "other", b: { knob: "repeats" } },
      { id: "start", block: "pan", in: "in", place: -1 },
      { id: "fed", block: "add", a: "start", b: "back" },
      { id: "kept", block: "write", line: "sides", in: "fed" },
      { id: "loud", block: "follow", in: "in", attack: 0.005, release: 0.2 },
      { id: "room", block: "range", in: "loud", times: -1, plus: 1, low: 0.2, high: 1 },
      { id: "wet", block: "multiply", a: "echo", b: "room" },
      { id: "out", block: "add", a: "in", b: "wet" },
    ],
    output: "out",
    level: 1,
  },
} as const satisfies Record<string, Recipe>;

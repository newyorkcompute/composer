import {
  defaultInstrumentIdForTrackName,
  INSTRUMENT_IDS,
  isInstrumentId,
  type InstrumentId,
} from "@composer/desktop/shared/instruments";

export { INSTRUMENT_IDS, isInstrumentId, defaultInstrumentIdForTrackName };
export type { InstrumentId };

export type InstrumentCategory = "drums" | "bass" | "keys" | "pads" | "leads" | "synth";

export const INSTRUMENT_CATEGORY_LABELS: Record<InstrumentCategory, string> = {
  drums: "Drums",
  bass: "Bass",
  keys: "Keys",
  pads: "Pads",
  leads: "Leads",
  synth: "Synth",
};

export const INSTRUMENT_CATEGORIES: readonly InstrumentCategory[] = [
  "drums",
  "bass",
  "keys",
  "pads",
  "leads",
  "synth",
];

export type InstrumentDefinition = {
  id: InstrumentId;
  label: string;
  category: InstrumentCategory;
  /** General MIDI program 0–127 for .mid export hint */
  gmProgram: number;
  /** true = each pitch is its own drum, played by DrumKit */
  isDrumKit: boolean;
  /** PolySynth options; ignored when isDrumKit. undefined = Tone defaults */
  polySynthOptions?: {
    oscillator: { type: "sine" | "square" | "sawtooth" | "triangle" };
    envelope: { attack: number; decay: number; sustain: number; release: number };
  };
};

export const INSTRUMENTS: readonly InstrumentDefinition[] = [
  {
    id: "drum-kit",
    label: "Drum Kit",
    category: "drums",
    gmProgram: 0,
    isDrumKit: true,
  },
  {
    id: "sub-bass",
    label: "Sub Bass",
    category: "bass",
    gmProgram: 38,
    isDrumKit: false,
    polySynthOptions: {
      oscillator: { type: "sawtooth" },
      envelope: { attack: 0.01, decay: 0.2, sustain: 0.4, release: 0.3 },
    },
  },
  {
    id: "reese-bass",
    label: "Reese Bass",
    category: "bass",
    gmProgram: 39,
    isDrumKit: false,
    polySynthOptions: {
      oscillator: { type: "sawtooth" },
      envelope: { attack: 0.02, decay: 0.3, sustain: 0.7, release: 0.5 },
    },
  },
  {
    id: "pluck-bass",
    label: "Pluck Bass",
    category: "bass",
    gmProgram: 36,
    isDrumKit: false,
    polySynthOptions: {
      oscillator: { type: "triangle" },
      envelope: { attack: 0.001, decay: 0.15, sustain: 0.1, release: 0.2 },
    },
  },
  {
    id: "piano",
    label: "Piano",
    category: "keys",
    gmProgram: 0,
    isDrumKit: false,
    polySynthOptions: {
      oscillator: { type: "triangle" },
      envelope: { attack: 0.01, decay: 0.5, sustain: 0.3, release: 0.8 },
    },
  },
  {
    id: "electric-piano",
    label: "Electric Piano",
    category: "keys",
    gmProgram: 4,
    isDrumKit: false,
    polySynthOptions: {
      oscillator: { type: "sine" },
      envelope: { attack: 0.02, decay: 0.4, sustain: 0.5, release: 0.6 },
    },
  },
  {
    id: "warm-pad",
    label: "Warm Pad",
    category: "pads",
    gmProgram: 89,
    isDrumKit: false,
    polySynthOptions: {
      oscillator: { type: "triangle" },
      envelope: { attack: 0.05, decay: 0.3, sustain: 0.6, release: 0.8 },
    },
  },
  {
    id: "choir-pad",
    label: "Choir Pad",
    category: "pads",
    gmProgram: 52,
    isDrumKit: false,
    polySynthOptions: {
      oscillator: { type: "sine" },
      envelope: { attack: 0.1, decay: 0.4, sustain: 0.8, release: 1.2 },
    },
  },
  {
    id: "square-lead",
    label: "Square Lead",
    category: "leads",
    gmProgram: 80,
    isDrumKit: false,
    polySynthOptions: {
      oscillator: { type: "square" },
      envelope: { attack: 0.005, decay: 0.1, sustain: 0.5, release: 0.2 },
    },
  },
  {
    id: "saw-lead",
    label: "Saw Lead",
    category: "leads",
    gmProgram: 81,
    isDrumKit: false,
    polySynthOptions: {
      oscillator: { type: "sawtooth" },
      envelope: { attack: 0.003, decay: 0.08, sustain: 0.6, release: 0.15 },
    },
  },
  {
    id: "pluck",
    label: "Pluck",
    category: "leads",
    gmProgram: 45,
    isDrumKit: false,
    polySynthOptions: {
      oscillator: { type: "triangle" },
      envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.1 },
    },
  },
  {
    id: "basic-synth",
    label: "Basic Synth",
    category: "synth",
    gmProgram: 81,
    isDrumKit: false,
  },
  {
    id: "arp-pluck",
    label: "Arp Pluck",
    category: "synth",
    gmProgram: 7,
    isDrumKit: false,
    polySynthOptions: {
      oscillator: { type: "square" },
      envelope: { attack: 0.002, decay: 0.08, sustain: 0.2, release: 0.15 },
    },
  },
] as const;

export const INSTRUMENTS_BY_ID: ReadonlyMap<InstrumentId, InstrumentDefinition> = new Map(
  INSTRUMENTS.map((instrument) => [instrument.id, instrument]),
);

export function getInstrument(id: InstrumentId): InstrumentDefinition {
  const instrument = INSTRUMENTS_BY_ID.get(id);
  if (!instrument) {
    throw new Error(`Unknown instrument id: ${id}`);
  }
  return instrument;
}

export function resolveTrackInstrumentId(track: {
  name: string;
  instrumentId?: string;
}): InstrumentId {
  if (track.instrumentId && isInstrumentId(track.instrumentId)) {
    return track.instrumentId;
  }
  return defaultInstrumentIdForTrackName(track.name);
}

/** The closest sound for each General MIDI family of eight programs. */
const INSTRUMENT_BY_GM_FAMILY: readonly InstrumentId[] = [
  "piano",
  "pluck", // Chromatic percussion
  "electric-piano", // Organ
  "pluck", // Guitar
  "sub-bass",
  "warm-pad", // Strings
  "warm-pad", // Ensemble
  "saw-lead", // Brass
  "square-lead", // Reed
  "square-lead", // Pipe
  "square-lead", // Synth lead
  "warm-pad", // Synth pad
  "warm-pad", // Synth effects
  "pluck", // World
  "pluck", // Percussive
  "basic-synth", // Sound effects
];

/** The instrument that best plays a track of a MIDI file. */
export function instrumentIdForMidiFileTrack(track: {
  name: string;
  isDrums: boolean;
  program: number;
}): InstrumentId {
  if (track.isDrums) return "drum-kit";
  // Program 0 is piano, but also what a file has when it never chose a sound.
  if (track.program === 0) {
    const named = defaultInstrumentIdForTrackName(track.name);
    return named === "basic-synth" ? "piano" : named;
  }
  const exact = INSTRUMENTS.find((instrument) => instrument.gmProgram === track.program);
  return exact?.id ?? INSTRUMENT_BY_GM_FAMILY[Math.floor(track.program / 8)];
}

/** Tighter than Tone's default 32 to limit CPU and voice stealing on dense MIDI. */
export const POLY_SYNTH_MAX_POLYPHONY = 24;

export function polySynthOptionsForInstrument(
  id: InstrumentId,
): InstrumentDefinition["polySynthOptions"] {
  return getInstrument(id).polySynthOptions;
}

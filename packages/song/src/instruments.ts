import {
  defaultInstrumentIdForTrackName,
  INSTRUMENT_IDS,
  instrumentIdForNewTrack,
  isDrumKitId,
  isInstrumentId,
  isRecordedKitId,
  type DrumKitId,
  type InstrumentId,
  type RecordedKitId,
} from "./instrument-ids";

export { INSTRUMENT_IDS, isDrumKitId, isInstrumentId, isRecordedKitId, defaultInstrumentIdForTrackName };
export type { DrumKitId, InstrumentId, RecordedKitId };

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
  /** true = each pitch is its own drum, played by DrumKit; otherwise NotePlayer plays it */
  isDrumKit: boolean;
};

export const INSTRUMENTS: readonly InstrumentDefinition[] = [
  {
    id: "drum-kit",
    label: "Basic Kit",
    category: "drums",
    gmProgram: 0,
    isDrumKit: true,
  },
  {
    id: "studio-kit",
    label: "Studio Kit",
    category: "drums",
    gmProgram: 0,
    isDrumKit: true,
  },
  {
    id: "rock-kit",
    label: "Rock Kit",
    category: "drums",
    gmProgram: 0,
    isDrumKit: true,
  },
  {
    id: "room-kit",
    label: "Big Room Kit",
    category: "drums",
    gmProgram: 0,
    isDrumKit: true,
  },
  {
    id: "seventies-kit",
    label: "70s Kit",
    category: "drums",
    gmProgram: 0,
    isDrumKit: true,
  },
  {
    id: "vintage-jazz-kit",
    label: "Vintage Jazz Kit",
    category: "drums",
    gmProgram: 0,
    isDrumKit: true,
  },
  {
    id: "808-kit",
    label: "808 Kit",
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
  },
  {
    id: "reese-bass",
    label: "Reese Bass",
    category: "bass",
    gmProgram: 39,
    isDrumKit: false,
  },
  {
    id: "pluck-bass",
    label: "Pluck Bass",
    category: "bass",
    gmProgram: 36,
    isDrumKit: false,
  },
  {
    id: "piano",
    label: "Piano",
    category: "keys",
    gmProgram: 0,
    isDrumKit: false,
  },
  {
    id: "electric-piano",
    label: "Electric Piano",
    category: "keys",
    gmProgram: 4,
    isDrumKit: false,
  },
  {
    id: "warm-pad",
    label: "Warm Pad",
    category: "pads",
    gmProgram: 89,
    isDrumKit: false,
  },
  {
    id: "choir-pad",
    label: "Choir Pad",
    category: "pads",
    gmProgram: 52,
    isDrumKit: false,
  },
  {
    id: "square-lead",
    label: "Square Lead",
    category: "leads",
    gmProgram: 80,
    isDrumKit: false,
  },
  {
    id: "saw-lead",
    label: "Saw Lead",
    category: "leads",
    gmProgram: 81,
    isDrumKit: false,
  },
  {
    id: "pluck",
    label: "Pluck",
    category: "leads",
    gmProgram: 45,
    isDrumKit: false,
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
  if (track.isDrums) return instrumentIdForNewTrack("Drums");
  // Program 0 is piano, but also what a file has when it never chose a sound.
  if (track.program === 0) {
    const named = instrumentIdForNewTrack(track.name);
    return named === "basic-synth" ? "piano" : named;
  }
  const exact = INSTRUMENTS.find((instrument) => instrument.gmProgram === track.program);
  return exact?.id ?? INSTRUMENT_BY_GM_FAMILY[Math.floor(track.program / 8)];
}

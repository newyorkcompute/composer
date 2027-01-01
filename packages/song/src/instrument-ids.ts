/** "drum-kit" is made by code. The others are recordings. */
export const DRUM_KIT_IDS = [
  "drum-kit",
  "studio-kit",
  "rock-kit",
  "room-kit",
  "seventies-kit",
  "vintage-jazz-kit",
  "808-kit",
] as const;

export type DrumKitId = (typeof DRUM_KIT_IDS)[number];
export type RecordedKitId = Exclude<DrumKitId, "drum-kit">;

export const INSTRUMENT_IDS = [
  ...DRUM_KIT_IDS,
  "sub-bass",
  "reese-bass",
  "pluck-bass",
  "piano",
  "electric-piano",
  "warm-pad",
  "choir-pad",
  "square-lead",
  "saw-lead",
  "pluck",
  "basic-synth",
  "arp-pluck",
] as const;

export type InstrumentId = (typeof INSTRUMENT_IDS)[number];

const INSTRUMENT_ID_SET = new Set<string>(INSTRUMENT_IDS);

export function isInstrumentId(value: string): value is InstrumentId {
  return INSTRUMENT_ID_SET.has(value);
}

export function isDrumKitId(value: string): value is DrumKitId {
  return (DRUM_KIT_IDS as readonly string[]).includes(value);
}

export function isRecordedKitId(value: string): value is RecordedKitId {
  return value !== "drum-kit" && isDrumKitId(value);
}

/** What plays new drums. Songs from before the recorded kits keep "drum-kit". */
const NEW_DRUMS: RecordedKitId = "studio-kit";

export function instrumentIdForNewTrack(name: string): InstrumentId {
  const id = defaultInstrumentIdForTrackName(name);
  return id === "drum-kit" ? NEW_DRUMS : id;
}

/** For a track that doesn't say what plays it, as in old songs. */
export function defaultInstrumentIdForTrackName(name: string): InstrumentId {
  const lower = name.toLowerCase();
  if (lower.includes("drum")) return "drum-kit";
  if (lower.includes("bass")) return "sub-bass";
  if (lower.includes("chord") || lower.includes("pad")) return "warm-pad";
  if (lower.includes("lead") || lower.includes("melody") || lower.includes("hook")) {
    return "square-lead";
  }
  if (lower.includes("arp")) return "arp-pluck";
  if (lower.includes("piano") || lower.includes("keys")) return "piano";
  return "basic-synth";
}

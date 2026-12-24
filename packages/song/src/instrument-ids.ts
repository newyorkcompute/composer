export const INSTRUMENT_IDS = [
  "drum-kit",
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

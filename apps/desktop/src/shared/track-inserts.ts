import { z } from "zod";

/**
 * Per-track insert chain: exactly three fixed slots (EQ → compressor → reverb).
 * There is no arbitrary plugin list; automation and future UI (#92) refer to the
 * stable {@link TRACK_INSERT_PARAM_SPECS} `automationTarget` ids
 * (e.g. `track.insert.eq.lowDb`).
 */
export const TRACK_INSERT_SLOT_ORDER = ["eq", "compressor", "reverb"] as const;

export type TrackInsertSlotId = (typeof TRACK_INSERT_SLOT_ORDER)[number];

export const TRACK_INSERT_SLOT_LABELS: Record<TrackInsertSlotId, string> = {
  eq: "EQ",
  compressor: "Compressor",
  reverb: "Reverb",
};

export interface TrackInsertParamSpec {
  name: string;
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
  unit: string;
  /** Stable automation target suffix, e.g. `track.insert.eq.lowDb`. */
  automationTarget: string;
}

export const TRACK_INSERT_PARAM_SPECS = {
  eq: [
    {
      name: "lowDb",
      label: "Low",
      min: -12,
      max: 12,
      step: 0.5,
      default: 0,
      unit: "dB",
      automationTarget: "track.insert.eq.lowDb",
    },
    {
      name: "midDb",
      label: "Mid",
      min: -12,
      max: 12,
      step: 0.5,
      default: 0,
      unit: "dB",
      automationTarget: "track.insert.eq.midDb",
    },
    {
      name: "highDb",
      label: "High",
      min: -12,
      max: 12,
      step: 0.5,
      default: 0,
      unit: "dB",
      automationTarget: "track.insert.eq.highDb",
    },
  ],
  compressor: [
    {
      name: "thresholdDb",
      label: "Threshold",
      min: -60,
      max: 0,
      step: 0.5,
      default: -18,
      unit: "dB",
      automationTarget: "track.insert.compressor.thresholdDb",
    },
    {
      name: "ratio",
      label: "Ratio",
      min: 1,
      max: 20,
      step: 0.1,
      default: 3,
      unit: ":1",
      automationTarget: "track.insert.compressor.ratio",
    },
    {
      name: "attackSeconds",
      label: "Attack",
      min: 0.001,
      max: 0.1,
      step: 0.001,
      default: 0.01,
      unit: "s",
      automationTarget: "track.insert.compressor.attackSeconds",
    },
    {
      name: "releaseSeconds",
      label: "Release",
      min: 0.01,
      max: 1,
      step: 0.01,
      default: 0.2,
      unit: "s",
      automationTarget: "track.insert.compressor.releaseSeconds",
    },
    {
      name: "kneeDb",
      label: "Knee",
      min: 0,
      max: 40,
      step: 0.5,
      default: 6,
      unit: "dB",
      automationTarget: "track.insert.compressor.kneeDb",
    },
  ],
  reverb: [
    {
      name: "decaySeconds",
      label: "Decay",
      min: 0.1,
      max: 4,
      step: 0.05,
      default: 1.2,
      unit: "s",
      automationTarget: "track.insert.reverb.decaySeconds",
    },
    {
      name: "preDelaySeconds",
      label: "Pre-delay",
      min: 0,
      max: 0.1,
      step: 0.001,
      default: 0.01,
      unit: "s",
      automationTarget: "track.insert.reverb.preDelaySeconds",
    },
    {
      name: "wet",
      label: "Wet",
      min: 0,
      max: 1,
      step: 0.01,
      default: 0.2,
      unit: "",
      automationTarget: "track.insert.reverb.wet",
    },
  ],
} as const satisfies Record<TrackInsertSlotId, readonly TrackInsertParamSpec[]>;

export type EqInsertParamName = (typeof TRACK_INSERT_PARAM_SPECS.eq)[number]["name"];
export type CompressorInsertParamName =
  (typeof TRACK_INSERT_PARAM_SPECS.compressor)[number]["name"];
export type ReverbInsertParamName = (typeof TRACK_INSERT_PARAM_SPECS.reverb)[number]["name"];

export interface EqInsert {
  bypass: boolean;
  lowDb: number;
  midDb: number;
  highDb: number;
}

export interface CompressorInsert {
  bypass: boolean;
  thresholdDb: number;
  ratio: number;
  attackSeconds: number;
  releaseSeconds: number;
  kneeDb: number;
  /**
   * External key input for sidechain ducking. When set, the compressor slot
   * ducks from this track's post-fader tap instead of self-keying via Tone.Compressor.
   */
  sidechainSourceTrackId: string | null;
}

export interface ReverbInsert {
  bypass: boolean;
  decaySeconds: number;
  preDelaySeconds: number;
  wet: number;
}

export interface TrackInserts {
  eq: EqInsert;
  compressor: CompressorInsert;
  reverb: ReverbInsert;
}

const finiteNumber = z.number().finite();

export const eqInsertSchema = z
  .object({
    bypass: z.boolean(),
    lowDb: finiteNumber.min(-12).max(12),
    midDb: finiteNumber.min(-12).max(12),
    highDb: finiteNumber.min(-12).max(12),
  })
  .strict();

const sidechainSourceTrackIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .nullable()
  .default(null);

export const compressorInsertSchema = z
  .object({
    bypass: z.boolean(),
    thresholdDb: finiteNumber.min(-60).max(0),
    ratio: finiteNumber.min(1).max(20),
    attackSeconds: finiteNumber.min(0.001).max(0.1),
    releaseSeconds: finiteNumber.min(0.01).max(1),
    kneeDb: finiteNumber.min(0).max(40),
    sidechainSourceTrackId: sidechainSourceTrackIdSchema,
  })
  .strict();

export const reverbInsertSchema = z
  .object({
    bypass: z.boolean(),
    decaySeconds: finiteNumber.min(0.1).max(4),
    preDelaySeconds: finiteNumber.min(0).max(0.1),
    wet: finiteNumber.min(0).max(1),
  })
  .strict();

export const trackInsertsSchema = z
  .object({
    eq: eqInsertSchema,
    compressor: compressorInsertSchema,
    reverb: reverbInsertSchema,
  })
  .strict();

function deepFreeze<T extends object>(value: T): T {
  Object.freeze(value);
  for (const key of Object.keys(value) as (keyof T)[]) {
    const child = value[key];
    if (child && typeof child === "object" && !Object.isFrozen(child)) {
      deepFreeze(child);
    }
  }
  return value;
}

export const DEFAULT_TRACK_INSERTS: TrackInserts = deepFreeze({
  eq: {
    bypass: true,
    lowDb: 0,
    midDb: 0,
    highDb: 0,
  },
  compressor: {
    bypass: true,
    thresholdDb: -18,
    ratio: 3,
    attackSeconds: 0.01,
    releaseSeconds: 0.2,
    kneeDb: 6,
    sidechainSourceTrackId: null,
  },
  reverb: {
    bypass: true,
    decaySeconds: 1.2,
    preDelaySeconds: 0.01,
    wet: 0.2,
  },
});

function isTrackInsertSlotId(slot: string): slot is TrackInsertSlotId {
  return (TRACK_INSERT_SLOT_ORDER as readonly string[]).includes(slot);
}

/** Deep-fresh factory; never shares nested object references with {@link DEFAULT_TRACK_INSERTS}. */
export function createDefaultTrackInserts(): TrackInserts {
  return {
    eq: {
      bypass: true,
      lowDb: 0,
      midDb: 0,
      highDb: 0,
    },
    compressor: {
      bypass: true,
      thresholdDb: -18,
      ratio: 3,
      attackSeconds: 0.01,
      releaseSeconds: 0.2,
      kneeDb: 6,
      sidechainSourceTrackId: null,
    },
    reverb: {
      bypass: true,
      decaySeconds: 1.2,
      preDelaySeconds: 0.01,
      wet: 0.2,
    },
  };
}

export function cloneTrackInserts(inserts: TrackInserts): TrackInserts {
  return {
    eq: { ...inserts.eq },
    compressor: { ...inserts.compressor },
    reverb: { ...inserts.reverb },
  };
}

/** External key id when compressor is active; otherwise null (self-key / bypassed). */
export function activeCompressorSidechainSourceId(
  inserts: TrackInserts,
): string | null {
  if (inserts.compressor.bypass) return null;
  return inserts.compressor.sidechainSourceTrackId;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function findParamSpec(
  slot: TrackInsertSlotId,
  param: string,
): TrackInsertParamSpec | undefined {
  return TRACK_INSERT_PARAM_SPECS[slot].find((spec) => spec.name === param);
}

export function clampTrackInsertParam(
  slot: TrackInsertSlotId,
  param: string,
  value: number,
): number | null {
  if (!Number.isFinite(value)) return null;
  const spec = findParamSpec(slot, param);
  if (!spec) return null;
  return clamp(value, spec.min, spec.max);
}

export function normalizeTrackInserts(value: unknown): TrackInserts {
  const parsed = trackInsertsSchema.safeParse(value);
  if (parsed.success) return cloneTrackInserts(parsed.data);
  return createDefaultTrackInserts();
}

export function updateTrackInsertBypass(
  inserts: TrackInserts,
  slot: TrackInsertSlotId,
  bypass: boolean,
): TrackInserts {
  if (!isTrackInsertSlotId(slot)) return inserts;
  if (inserts[slot].bypass === bypass) return inserts;
  return {
    ...inserts,
    [slot]: {
      ...inserts[slot],
      bypass,
    },
  };
}

export function updateTrackInsertParam(
  inserts: TrackInserts,
  slot: TrackInsertSlotId,
  param: string,
  value: number,
): TrackInserts | null {
  if (!isTrackInsertSlotId(slot)) return null;
  const clamped = clampTrackInsertParam(slot, param, value);
  if (clamped === null) return null;
  const current = inserts[slot];
  if (!(param in current)) return null;
  const typedParam = param as keyof typeof current;
  if (typedParam === "bypass") return null;
  if (current[typedParam] === clamped) return inserts;
  return {
    ...inserts,
    [slot]: {
      ...current,
      [typedParam]: clamped,
    },
  };
}

export function resetTrackInsert(
  inserts: TrackInserts,
  slot: TrackInsertSlotId,
  options?: { preserveBypass?: boolean },
): TrackInserts {
  if (!isTrackInsertSlotId(slot)) return inserts;
  const preserveBypass = options?.preserveBypass ?? true;
  const bypass = preserveBypass ? inserts[slot].bypass : DEFAULT_TRACK_INSERTS[slot].bypass;
  const defaults = DEFAULT_TRACK_INSERTS[slot];
  if (slot === "compressor") {
    return {
      ...inserts,
      compressor: {
        ...DEFAULT_TRACK_INSERTS.compressor,
        bypass,
        // Routing cable: keep sidechain assignment across param reset.
        sidechainSourceTrackId: inserts.compressor.sidechainSourceTrackId,
      },
    };
  }
  return {
    ...inserts,
    [slot]: {
      ...defaults,
      bypass,
    },
  };
}

export function updateCompressorSidechainSource(
  inserts: TrackInserts,
  sidechainSourceTrackId: string | null,
): TrackInserts {
  if (inserts.compressor.sidechainSourceTrackId === sidechainSourceTrackId) {
    return inserts;
  }
  return {
    ...inserts,
    compressor: {
      ...inserts.compressor,
      sidechainSourceTrackId,
    },
  };
}

function formatSignatureNumber(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(6).replace(/\.?0+$/, "");
}

/** Bypass/active topology only, plus compressor sidechain key id when active. */
export function trackInsertsGraphSignature(inserts: TrackInserts): string {
  return TRACK_INSERT_SLOT_ORDER
    .map((slot) => {
      const active = inserts[slot].bypass ? "b" : "a";
      if (slot !== "compressor") return `${slot}:${active}`;
      const sidechain = inserts.compressor.sidechainSourceTrackId ?? "-";
      return `${slot}:${active}:sc=${sidechain}`;
    })
    .join("|");
}

/** All numeric parameter values in stable slot/param order. */
export function trackInsertsParameterSignature(inserts: TrackInserts): string {
  const parts: string[] = [];
  for (const slot of TRACK_INSERT_SLOT_ORDER) {
    for (const spec of TRACK_INSERT_PARAM_SPECS[slot]) {
      const value = inserts[slot][spec.name as keyof TrackInserts[typeof slot]];
      if (typeof value !== "number") continue;
      parts.push(`${slot}.${spec.name}=${formatSignatureNumber(value)}`);
    }
  }
  return parts.join("|");
}

/** Clear sidechain refs that point at deleted tracks. */
export function scrubInsertsSidechainForRemovedTracks(
  inserts: TrackInserts,
  removedTrackIds: ReadonlySet<string>,
): TrackInserts {
  const sourceId = inserts.compressor.sidechainSourceTrackId;
  if (!sourceId || !removedTrackIds.has(sourceId)) return inserts;
  return {
    ...inserts,
    compressor: {
      ...inserts.compressor,
      sidechainSourceTrackId: null,
    },
  };
}

export function trackInsertsEqual(a: TrackInserts, b: TrackInserts): boolean {
  return (
    trackInsertsGraphSignature(a) === trackInsertsGraphSignature(b) &&
    trackInsertsParameterSignature(a) === trackInsertsParameterSignature(b)
  );
}

/** Stable playback/mix fingerprint for committed insert state. */
export function trackInsertsPlaybackSignature(inserts: TrackInserts): string {
  return `${trackInsertsGraphSignature(inserts)};${trackInsertsParameterSignature(inserts)}`;
}

import { formatTrackInsertParamValue } from "./track-insert-format";
import {
  TRACK_INSERT_LABELS,
  TRACK_INSERT_PARAM_SPECS,
  TRACK_INSERT_TYPES,
  type TrackInsert,
  type TrackInserts,
  type TrackInsertParamSpec,
  type TrackInsertType,
} from "./track-inserts";

const TRACK_MIX_TARGETS = ["track.volume", "track.pan"] as const;

type TrackMixTarget = (typeof TRACK_MIX_TARGETS)[number];

/** The device's type, its setting, then the device's id. */
export type InsertAutomationTarget = `insert:${TrackInsertType}:${string}:${string}`;

/** What a curve on a track can move: its fader, its pan, or one setting of one of its devices. */
export type TrackAutomationTarget = TrackMixTarget | InsertAutomationTarget;

export interface AutomationTargetSpec {
  target: TrackAutomationTarget;
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
  /** On a log scale, a straight line on the lane passes every octave in the same time. */
  scale: "linear" | "log";
  formatValue: (value: number) => string;
}

function formatLinearGain(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return `${rounded.toFixed(2)}×`;
}

function formatPan(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  if (rounded === 0) return "C";
  return rounded > 0 ? `R${rounded.toFixed(2)}` : `L${Math.abs(rounded).toFixed(2)}`;
}

const TRACK_MIX_SPECS: Record<TrackMixTarget, AutomationTargetSpec> = {
  "track.volume": {
    target: "track.volume",
    label: "Volume",
    min: 0,
    max: 2,
    step: 0.01,
    default: 1,
    scale: "linear",
    formatValue: formatLinearGain,
  },
  "track.pan": {
    target: "track.pan",
    label: "Pan",
    min: -1,
    max: 1,
    step: 0.01,
    default: 0,
    scale: "linear",
    formatValue: formatPan,
  },
};

const INSERT_TARGET_PATTERN = /^insert:([a-z]+):([A-Za-z]+):(.+)$/;

function automatableParams(type: TrackInsertType): readonly TrackInsertParamSpec[] {
  const specs: readonly TrackInsertParamSpec[] = TRACK_INSERT_PARAM_SPECS[type];
  return specs.filter(({ isFixed }) => !isFixed);
}

/** Null when the target isn't a device's, or names a setting that can't change over time. */
export function parseInsertTarget(
  target: string,
): { insertId: string; type: TrackInsertType; param: TrackInsertParamSpec } | null {
  const [, type, name, insertId] = INSERT_TARGET_PATTERN.exec(target) ?? [];
  if (!type || !insertId || !Object.hasOwn(TRACK_INSERT_PARAM_SPECS, type)) return null;
  const insertType = type as TrackInsertType;
  const param = automatableParams(insertType).find((spec) => spec.name === name);
  return param ? { insertId, type: insertType, param } : null;
}

/** Null for a setting that can't change over time. */
export function insertAutomationTarget(
  { id, type }: Pick<TrackInsert, "id" | "type">,
  paramName: string,
): InsertAutomationTarget | null {
  const isAutomatable = automatableParams(type).some(({ name }) => name === paramName);
  return isAutomatable ? `insert:${type}:${paramName}:${id}` : null;
}

/** A device's type and one of its settings, such as "filter.highCutHz". */
export type InsertSettingName = `${TrackInsertType}.${string}`;

/** Every device setting that can change over time. */
export const AUTOMATABLE_INSERT_SETTINGS = TRACK_INSERT_TYPES.flatMap((type) =>
  automatableParams(type).map(({ name }): InsertSettingName => `${type}.${name}`),
);

const isMixTarget = (target: string): target is TrackMixTarget =>
  (TRACK_MIX_TARGETS as readonly string[]).includes(target);

export function isAutomationTarget(target: string): target is TrackAutomationTarget {
  return isMixTarget(target) || parseInsertTarget(target) !== null;
}

function createInsertTargetSpec(target: InsertAutomationTarget): AutomationTargetSpec {
  const parsed = parseInsertTarget(target);
  if (!parsed) throw new Error(`Unknown automation target: ${target}`);
  const { type, param } = parsed;
  const { min, max, step, default: defaultValue } = param;
  return {
    target,
    label: `${TRACK_INSERT_LABELS[type]}: ${param.label}`,
    min,
    max,
    step,
    default: defaultValue,
    scale: param.unit === "Hz" ? "log" : "linear",
    formatValue: (value) => formatTrackInsertParamValue(param, value),
  };
}

/** Evaluating a curve asks for these over and over. */
const insertTargetSpecs = new Map<InsertAutomationTarget, AutomationTargetSpec>();

export function getAutomationTargetSpec(target: TrackAutomationTarget): AutomationTargetSpec {
  if (isMixTarget(target)) return TRACK_MIX_SPECS[target];
  const known = insertTargetSpecs.get(target);
  if (known) return known;
  const spec = createInsertTargetSpec(target);
  insertTargetSpecs.set(target, spec);
  return spec;
}

export interface AutomationTargetGroup {
  /** Unique on the track. */
  id: string;
  label: string;
  targets: readonly { target: TrackAutomationTarget; label: string }[];
}

/** Everything a curve can move on a track with these devices, in the order the sound meets them. */
export function listAutomationTargets(inserts: TrackInserts): AutomationTargetGroup[] {
  return [
    {
      id: "track",
      label: "Track",
      targets: TRACK_MIX_TARGETS.map((target) => ({
        target,
        label: TRACK_MIX_SPECS[target].label,
      })),
    },
    ...inserts.map((insert, index) => {
      const sameBefore = inserts.slice(0, index).filter(({ type }) => type === insert.type).length;
      const label = TRACK_INSERT_LABELS[insert.type];
      return {
        id: insert.id,
        label: sameBefore > 0 ? `${label} ${sameBefore + 1}` : label,
        targets: automatableParams(insert.type).flatMap((param) => {
          const target = insertAutomationTarget(insert, param.name);
          return target ? [{ target, label: param.label }] : [];
        }),
      };
    }),
  ];
}

/** False once the device that the target belongs to is gone. */
export function hasAutomationTarget(
  inserts: TrackInserts,
  target: TrackAutomationTarget,
): boolean {
  const parsed = parseInsertTarget(target);
  return !parsed || inserts.some(({ id, type }) => id === parsed.insertId && type === parsed.type);
}

/** The value a track has while no curve moves it. */
export function automationBaseValue(
  track: { volume: number; pan: number; inserts: TrackInserts },
  target: TrackAutomationTarget,
): number {
  if (target === "track.volume") return track.volume;
  if (target === "track.pan") return track.pan;
  const parsed = parseInsertTarget(target);
  const insert = track.inserts.find(({ id }) => id === parsed?.insertId);
  const values: Partial<Record<string, unknown>> = insert ?? {};
  return clampAutomationTargetValue(target, Number(values[parsed?.param.name ?? ""]));
}

/** Clamps finite runtime values; non-finite inputs fall back to the target default. */
export function clampAutomationTargetValue(target: TrackAutomationTarget, value: number): number {
  const spec = getAutomationTargetSpec(target);
  if (!Number.isFinite(value)) return spec.default;
  return Math.min(spec.max, Math.max(spec.min, value));
}

/** Where a value sits between the bottom of the lane, 0, and its top, 1. */
export function automationValueToHeight(target: TrackAutomationTarget, value: number): number {
  const { min, max, scale } = getAutomationTargetSpec(target);
  const clamped = clampAutomationTargetValue(target, value);
  return scale === "log"
    ? Math.log(clamped / min) / Math.log(max / min)
    : (clamped - min) / (max - min);
}

export function automationHeightToValue(target: TrackAutomationTarget, height: number): number {
  const { min, max } = getAutomationTargetSpec(target);
  return interpolateAutomation(target, min, max, Math.min(1, Math.max(0, height)));
}

/** The value part of the way along the straight line between two points. */
export function interpolateAutomation(
  target: TrackAutomationTarget,
  from: number,
  to: number,
  fraction: number,
): number {
  const { scale } = getAutomationTargetSpec(target);
  const value =
    scale === "log" ? from * (to / from) ** fraction : from + fraction * (to - from);
  return clampAutomationTargetValue(target, value);
}

const LOG_STEPS_PER_OCTAVE = 12;

/** Moves a value by whole steps. On a log scale a step is a semitone. */
export function nudgeAutomationValue(
  target: TrackAutomationTarget,
  value: number,
  steps: number,
): number {
  const { scale, step } = getAutomationTargetSpec(target);
  return clampAutomationTargetValue(
    target,
    scale === "log" ? value * 2 ** (steps / LOG_STEPS_PER_OCTAVE) : value + steps * step,
  );
}

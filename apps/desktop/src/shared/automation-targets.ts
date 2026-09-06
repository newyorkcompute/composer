import {
  TRACK_INSERT_PARAM_SPECS,
  TRACK_INSERT_SLOT_LABELS,
  type TrackInsertSlotId,
} from "./track-inserts";

/** v11 persisted automation targets (track volume and pan only). */
export const TRACK_AUTOMATION_TARGETS_V11 = ["track.volume", "track.pan"] as const;

export type TrackAutomationTargetV11 = (typeof TRACK_AUTOMATION_TARGETS_V11)[number];

type TrackInsertAutomationTarget =
  (typeof TRACK_INSERT_PARAM_SPECS)[TrackInsertSlotId][number]["automationTarget"];

/** Full automation target namespace, including future built-in FX parameters. */
export type AutomationTarget = TrackAutomationTargetV11 | TrackInsertAutomationTarget;

export interface AutomationTargetSpec {
  target: AutomationTarget;
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
  unit: string;
  /** When false, project schema v11 rejects persisted lanes for this target. */
  supportedInV11: boolean;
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

function formatInsertParam(value: number, unit: string): string {
  const rounded = Math.round(value * 1000) / 1000;
  return unit ? `${rounded}${unit}` : `${rounded}`;
}

const TRACK_TARGET_SPECS_V11: Record<TrackAutomationTargetV11, AutomationTargetSpec> = {
  "track.volume": {
    target: "track.volume",
    label: "Volume",
    min: 0,
    max: 2,
    step: 0.01,
    default: 1,
    unit: "×",
    supportedInV11: true,
    formatValue: formatLinearGain,
  },
  "track.pan": {
    target: "track.pan",
    label: "Pan",
    min: -1,
    max: 1,
    step: 0.01,
    default: 0,
    unit: "",
    supportedInV11: true,
    formatValue: formatPan,
  },
};

const INSERT_TARGET_SPECS: AutomationTargetSpec[] = (
  Object.keys(TRACK_INSERT_PARAM_SPECS) as TrackInsertSlotId[]
).flatMap((slot) =>
  TRACK_INSERT_PARAM_SPECS[slot].map((param) => ({
    target: param.automationTarget as TrackInsertAutomationTarget,
    label: `${TRACK_INSERT_SLOT_LABELS[slot]} ${param.label}`,
    min: param.min,
    max: param.max,
    step: param.step,
    default: param.default,
    unit: param.unit,
    supportedInV11: false,
    formatValue: (value: number) => formatInsertParam(value, param.unit),
  })),
);

const ALL_AUTOMATION_TARGET_SPECS: readonly AutomationTargetSpec[] = Object.freeze([
  ...Object.values(TRACK_TARGET_SPECS_V11).map((spec) => Object.freeze({ ...spec })),
  ...INSERT_TARGET_SPECS.map((spec) => Object.freeze({ ...spec })),
]);

const automationTargetSpecById = new Map<AutomationTarget, AutomationTargetSpec>(
  ALL_AUTOMATION_TARGET_SPECS.map((spec) => [spec.target, spec]),
);

function copyTargetSpec(spec: AutomationTargetSpec): AutomationTargetSpec {
  return Object.freeze({ ...spec });
}

/** Lookup metadata for any known automation target id. */
export function getAutomationTargetSpec(
  target: AutomationTarget,
): AutomationTargetSpec | undefined {
  const spec = automationTargetSpecById.get(target);
  return spec ? copyTargetSpec(spec) : undefined;
}

/** All known automation targets, including unsupported v11 FX parameters. */
export function listAutomationTargetSpecs(): readonly AutomationTargetSpec[] {
  return Object.freeze(ALL_AUTOMATION_TARGET_SPECS.map(copyTargetSpec));
}

/** Targets allowed in v11 project files. */
export function listV11AutomationTargetSpecs(): readonly AutomationTargetSpec[] {
  return Object.freeze(
    TRACK_AUTOMATION_TARGETS_V11.map((target) => copyTargetSpec(TRACK_TARGET_SPECS_V11[target])),
  );
}

export function isV11AutomationTarget(target: string): target is TrackAutomationTargetV11 {
  return (TRACK_AUTOMATION_TARGETS_V11 as readonly string[]).includes(target);
}

/** Clamps finite runtime values; non-finite inputs fall back to the target default. */
export function clampAutomationTargetValue(
  target: TrackAutomationTargetV11,
  value: number,
): number {
  const spec = TRACK_TARGET_SPECS_V11[target];
  if (!Number.isFinite(value)) return spec.default;
  return Math.min(spec.max, Math.max(spec.min, value));
}

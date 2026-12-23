/** v11 persisted automation targets (track volume and pan only). */
export const TRACK_AUTOMATION_TARGETS_V11 = ["track.volume", "track.pan"] as const;

export type TrackAutomationTargetV11 = (typeof TRACK_AUTOMATION_TARGETS_V11)[number];

export interface AutomationTargetSpec {
  target: TrackAutomationTargetV11;
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
  unit: string;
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

const TRACK_TARGET_SPECS_V11: Record<TrackAutomationTargetV11, AutomationTargetSpec> = {
  "track.volume": {
    target: "track.volume",
    label: "Volume",
    min: 0,
    max: 2,
    step: 0.01,
    default: 1,
    unit: "×",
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
    formatValue: formatPan,
  },
};

function copyTargetSpec(spec: AutomationTargetSpec): AutomationTargetSpec {
  return Object.freeze({ ...spec });
}

export function getAutomationTargetSpec(target: TrackAutomationTargetV11): AutomationTargetSpec {
  return copyTargetSpec(TRACK_TARGET_SPECS_V11[target]);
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

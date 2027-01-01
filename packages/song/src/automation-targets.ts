import { MASTER_CHANNEL_ID } from "./mix-channels";
import {
  formatRecipeKnob,
  isRecipeKnobAutomatable,
  recipeKnobAt,
  recipeKnobPosition,
  recipeKnobValue,
} from "./recipe-knobs";
import type { RecipeKnob } from "./recipes";
import { formatTrackInsertParamValue } from "./track-insert-format";
import {
  insertLabel,
  TRACK_INSERT_LABELS,
  TRACK_INSERT_PARAM_SPECS,
  TRACK_INSERT_TYPES,
  type PluginKnob,
  type PluginSound,
  type RecipeInsert,
  type TrackInsert,
  type TrackInserts,
  type TrackInsertParamSpec,
  type TrackInsertType,
} from "./track-inserts";

const MIX_TARGETS = ["track.volume", "track.pan", "master.volume"] as const;

type MixTarget = (typeof MIX_TARGETS)[number];

/** The device's type, its setting, then the device's id. */
export type InsertAutomationTarget = `insert:${TrackInsertType}:${string}:${string}`;

/** The plugin's number for the knob, then the device's id, or nothing for what plays the track's notes. */
export type KnobAutomationTarget = `knob:${number}:${string}`;

/** The id of a knob of a described effect, then the device's id. */
export type RecipeAutomationTarget = `recipe:${string}:${string}`;

/**
 * What a curve can move: a fader, a pan, or one setting of one device or plugin. A group's fader is a
 * "track.volume" too. The whole mix has its own, because its fader ends at 0 dB.
 */
export type TrackAutomationTarget =
  | MixTarget
  | InsertAutomationTarget
  | KnobAutomationTarget
  | RecipeAutomationTarget;

export interface AutomationTargetSpec {
  target: TrackAutomationTarget;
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

const MIX_SPECS: Record<MixTarget, AutomationTargetSpec> = {
  "track.volume": {
    target: "track.volume",
    min: 0,
    max: 2,
    step: 0.01,
    default: 1,
    scale: "linear",
    formatValue: formatLinearGain,
  },
  "track.pan": {
    target: "track.pan",
    min: -1,
    max: 1,
    step: 0.01,
    default: 0,
    scale: "linear",
    formatValue: formatPan,
  },
  "master.volume": {
    target: "master.volume",
    min: 0,
    max: 1,
    step: 0.01,
    default: 1,
    scale: "linear",
    formatValue: formatLinearGain,
  },
};

const MIX_LABELS: Record<MixTarget, string> = {
  "track.volume": "Volume",
  "track.pan": "Pan",
  "master.volume": "Volume",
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

const KNOB_TARGET_PATTERN = /^knob:(\d{1,10}):(.*)$/;

/** Null when the target isn't a knob of a plugin. Without an `insertId`, the plugin plays the notes. */
export function parseKnobTarget(target: string): { knobId: number; insertId: string | undefined } | null {
  const [, knobId, insertId] = KNOB_TARGET_PATTERN.exec(target) ?? [];
  return knobId === undefined ? null : { knobId: Number(knobId), insertId: insertId || undefined };
}

export const knobAutomationTarget = (knobId: number, insertId = ""): KnobAutomationTarget =>
  `knob:${knobId}:${insertId}`;

const RECIPE_TARGET_PATTERN = /^recipe:([A-Za-z0-9]{1,32}):(.+)$/;

/** Null when the target isn't a knob of a described effect. */
export function parseRecipeTarget(target: string): { knobId: string; insertId: string } | null {
  const [, knobId, insertId] = RECIPE_TARGET_PATTERN.exec(target) ?? [];
  return knobId && insertId ? { knobId, insertId } : null;
}

/** Null for a setting that can't change over time. */
export function insertAutomationTarget(
  insert: RecipeInsert | Pick<Exclude<TrackInsert, RecipeInsert>, "id" | "type">,
  paramName: string,
): InsertAutomationTarget | RecipeAutomationTarget | null {
  if (insert.type === "plugin") return null;
  if (insert.type === "recipe") {
    const knob = insert.recipe.knobs.find((candidate) => candidate.id === paramName);
    return knob && isRecipeKnobAutomatable(knob) ? `recipe:${knob.id}:${insert.id}` : null;
  }
  const { id, type } = insert;
  const isAutomatable = automatableParams(type).some(({ name }) => name === paramName);
  return isAutomatable ? `insert:${type}:${paramName}:${id}` : null;
}

/** A device's type and one of its settings, such as "filter.highCutHz". */
export type InsertSettingName = `${TrackInsertType}.${string}`;

/** Every device setting that can change over time. */
export const AUTOMATABLE_INSERT_SETTINGS = TRACK_INSERT_TYPES.flatMap((type) =>
  automatableParams(type).map(({ name }): InsertSettingName => `${type}.${name}`),
);

/** Whether it is a volume or a pan, and not part of the sound of a device or an instrument. */
export const isMixTarget = (target: string): target is MixTarget =>
  (MIX_TARGETS as readonly string[]).includes(target);

export function isAutomationTarget(target: string): target is TrackAutomationTarget {
  return (
    isMixTarget(target) ||
    parseInsertTarget(target) !== null ||
    parseKnobTarget(target) !== null ||
    parseRecipeTarget(target) !== null
  );
}

function createInsertTargetSpec(target: InsertAutomationTarget): AutomationTargetSpec {
  const parsed = parseInsertTarget(target);
  if (!parsed) throw new Error(`Unknown automation target: ${target}`);
  const { param } = parsed;
  const { min, max, step, default: defaultValue } = param;
  return {
    target,
    min,
    max,
    step,
    default: defaultValue,
    scale: param.unit === "Hz" ? "log" : "linear",
    formatValue: (value) => formatTrackInsertParamValue(param, value),
  };
}

/** How far a knob is turned. Only the device itself can tell what that is in its own words. */
const createKnobTargetSpec = (target: KnobAutomationTarget | RecipeAutomationTarget): AutomationTargetSpec => ({
  target,
  min: 0,
  max: 1,
  step: 0.01,
  default: 0,
  scale: "linear",
  formatValue: (value) => `${Math.round(value * 100)}%`,
});

const isKnobTarget = (target: TrackAutomationTarget): target is KnobAutomationTarget =>
  parseKnobTarget(target) !== null;

const isRecipeTarget = (target: TrackAutomationTarget): target is RecipeAutomationTarget =>
  parseRecipeTarget(target) !== null;

/** Evaluating a curve asks for these over and over. */
const deviceTargetSpecs = new Map<TrackAutomationTarget, AutomationTargetSpec>();

export function getAutomationTargetSpec(target: TrackAutomationTarget): AutomationTargetSpec {
  if (isMixTarget(target)) return MIX_SPECS[target];
  const known = deviceTargetSpecs.get(target);
  if (known) return known;
  const spec =
    isKnobTarget(target) || isRecipeTarget(target) ? createKnobTargetSpec(target) : createInsertTargetSpec(target);
  deviceTargetSpecs.set(target, spec);
  return spec;
}

export interface AutomationTargetGroup {
  /** Unique on the channel. */
  id: string;
  label: string;
  targets: readonly { target: TrackAutomationTarget; label: string }[];
  /** Set for a plugin, of which only the knobs that someone has chosen are here. */
  plugin?: { name: string; insertId: string | undefined };
}

/** A track, a group or the whole mix. Only tracks have a pan. */
interface TargetChannel {
  id: string;
  pan?: number;
  inserts: TrackInserts;
  /** What plays its notes, unless that is one of Composer's own instruments. */
  plugin?: PluginSound;
}

type PluginOwner = Pick<TargetChannel, "inserts" | "plugin">;

function findPluginKnob(
  { inserts, plugin: instrument }: PluginOwner,
  target: string,
): { plugin: PluginSound; knob: PluginKnob } | null {
  const parsed = parseKnobTarget(target);
  if (!parsed) return null;
  const { knobId, insertId } = parsed;
  const insert = inserts.find(({ id }) => id === insertId);
  const plugin = insertId === undefined ? instrument : insert?.type === "plugin" ? insert : undefined;
  const knob = plugin?.knobs?.find(({ id }) => id === knobId);
  return plugin && knob ? { plugin, knob } : null;
}

function findRecipeKnob(
  { inserts }: Pick<TargetChannel, "inserts">,
  target: string,
): { insert: RecipeInsert; knob: RecipeKnob } | null {
  const parsed = parseRecipeTarget(target);
  const insert = inserts.find(({ id }) => id === parsed?.insertId);
  if (insert?.type !== "recipe") return null;
  const knob = insert.recipe.knobs.find(({ id }) => id === parsed?.knobId);
  return knob && isRecipeKnobAutomatable(knob) ? { insert, knob } : null;
}

/** A value of a curve the way people read it, such as "1.2 kHz". */
export function formatAutomationValue(
  channel: Pick<TargetChannel, "inserts">,
  target: TrackAutomationTarget,
  value: number,
): string {
  const found = findRecipeKnob(channel, target);
  return found
    ? formatRecipeKnob(found.knob, recipeKnobAt(found.knob, value))
    : getAutomationTargetSpec(target).formatValue(value);
}

/** What a curve moves, such as "Volume" or "Filter: High cut". */
export function automationLabel(owner: PluginOwner, target: TrackAutomationTarget): string {
  if (isMixTarget(target)) return MIX_LABELS[target];
  const own = parseInsertTarget(target);
  if (own) return `${TRACK_INSERT_LABELS[own.type]}: ${own.param.label}`;
  const described = findRecipeKnob(owner, target);
  if (described) return `${insertLabel(described.insert)}: ${described.knob.name}`;
  const found = findPluginKnob(owner, target);
  return found ? `${found.plugin.name}: ${found.knob.name}` : "Plugin knob";
}

export function volumeTargetOf({ id }: Pick<TargetChannel, "id">): MixTarget {
  return id === MASTER_CHANNEL_ID ? "master.volume" : "track.volume";
}

export function isVolumeTarget(target: TrackAutomationTarget): boolean {
  return target === "track.volume" || target === "master.volume";
}

function mixTargetsOf(channel: Omit<TargetChannel, "inserts">): MixTarget[] {
  return [volumeTargetOf(channel), ...(channel.pan === undefined ? [] : ["track.pan" as const])];
}

function kindOf({ id, pan }: Omit<TargetChannel, "inserts">): string {
  if (id === MASTER_CHANNEL_ID) return "Whole mix";
  return pan === undefined ? "Group" : "Track";
}

const pluginTargets = ({ name, knobs = [] }: PluginSound, insertId?: string) => ({
  plugin: { name, insertId },
  targets: knobs.map((knob) => ({ target: knobAutomationTarget(knob.id, insertId), label: knob.name })),
});

/** Everything a curve can move on a channel, its devices in the order the sound meets them. */
export function listAutomationTargets(channel: TargetChannel): AutomationTargetGroup[] {
  const { inserts, plugin } = channel;
  return [
    {
      id: "mix",
      label: kindOf(channel),
      targets: mixTargetsOf(channel).map((target) => ({ target, label: MIX_LABELS[target] })),
    },
    ...(plugin ? [{ id: "instrument", label: plugin.name, ...pluginTargets(plugin) }] : []),
    ...inserts.map((insert, index) => {
      const name = insertLabel(insert);
      const sameBefore = inserts.slice(0, index).filter((other) => insertLabel(other) === name).length;
      const label = sameBefore > 0 ? `${name} ${sameBefore + 1}` : name;
      if (insert.type === "plugin") return { id: insert.id, label, ...pluginTargets(insert, insert.id) };
      const settings =
        insert.type === "recipe"
          ? insert.recipe.knobs.map((knob) => ({ name: knob.id, label: knob.name }))
          : automatableParams(insert.type);
      return {
        id: insert.id,
        label,
        targets: settings.flatMap((setting) => {
          const target = insertAutomationTarget(insert, setting.name);
          return target ? [{ target, label: setting.label }] : [];
        }),
      };
    }),
  ];
}

/** False for a setting the channel never had, or once the device that has it is gone. */
export function hasAutomationTarget(
  channel: TargetChannel,
  target: TrackAutomationTarget,
): boolean {
  if (isMixTarget(target)) return mixTargetsOf(channel).includes(target);
  if (isKnobTarget(target)) return findPluginKnob(channel, target) !== null;
  if (isRecipeTarget(target)) return findRecipeKnob(channel, target) !== null;
  const parsed = parseInsertTarget(target);
  return parsed !== null && channel.inserts.some(({ id, type }) => id === parsed.insertId && type === parsed.type);
}

/** The value a setting has while no curve moves it. */
export function automationBaseValue(
  channel: PluginOwner & { volume: number; pan?: number },
  target: TrackAutomationTarget,
): number {
  if (target === "track.pan") return channel.pan ?? MIX_SPECS[target].default;
  if (isMixTarget(target)) return channel.volume;
  if (isKnobTarget(target)) return findPluginKnob(channel, target)?.knob.value ?? 0;
  if (isRecipeTarget(target)) {
    const found = findRecipeKnob(channel, target);
    return found ? recipeKnobPosition(found.knob, recipeKnobValue(found.insert, found.knob)) : 0;
  }
  const parsed = parseInsertTarget(target);
  const insert = channel.inserts.find(({ id }) => id === parsed?.insertId);
  const values: Partial<Record<string, unknown>> = { ...insert };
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

import { z } from "zod";
import { recipeSchema } from "./recipe-program";
import { recipeValuesSchema, type Recipe } from "./recipes";

/** The stock devices, in the order the "Add device" menu lists them. */
export const TRACK_INSERT_TYPES = [
  "eq",
  "compressor",
  "limiter",
  "gate",
  "deesser",
  "reverb",
  "delay",
  "filter",
  "distortion",
  "saturator",
  "bitcrusher",
  "chorus",
  "flanger",
  "phaser",
  "tremolo",
  "utility",
] as const;

export type TrackInsertType = (typeof TRACK_INSERT_TYPES)[number];

export const TRACK_INSERT_LABELS: Record<TrackInsertType, string> = {
  eq: "EQ",
  compressor: "Compressor",
  limiter: "Limiter",
  gate: "Gate",
  deesser: "De-esser",
  reverb: "Reverb",
  delay: "Delay",
  filter: "Filter",
  distortion: "Distortion",
  saturator: "Saturator",
  bitcrusher: "Bitcrusher",
  chorus: "Chorus",
  flanger: "Flanger",
  phaser: "Phaser",
  tremolo: "Tremolo",
  utility: "Utility",
};

export interface TrackInsertParamSpec {
  name: string;
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
  /** A switch is off at 0 and on at 1. */
  unit: "" | "dB" | "Hz" | "s" | ":1" | "%" | "beats" | "switch";
  /** Can't change over time: it is a switch, or the device has to stop its sound to change it. */
  isFixed?: boolean;
}

const bandHz = (label: string, defaultHz: number) =>
  ({ label, min: 20, max: 20_000, step: 1, default: defaultHz, unit: "Hz" }) as const;
const bandDb = (label: string) =>
  ({ label, min: -12, max: 12, step: 0.5, default: 0, unit: "dB" }) as const;
const bandQ = (label: string) =>
  ({ label, min: 0.3, max: 8, step: 0.1, default: 1, unit: "" }) as const;
const percent = (label: string, defaultValue: number) =>
  ({ label, min: 0, max: 1, step: 0.01, default: defaultValue, unit: "%" }) as const;

const toggle = (label: string) =>
  ({ label, min: 0, max: 1, step: 1, default: 0, unit: "switch", isFixed: true }) as const;

/** The effects package reads the settings of its effects in this order. */
export const TRACK_INSERT_PARAM_SPECS = {
  eq: [
    { name: "lowHz", ...bandHz("Low frequency", 100) },
    { name: "lowDb", ...bandDb("Low gain") },
    { name: "lowMidHz", ...bandHz("Low mid frequency", 350) },
    { name: "lowMidDb", ...bandDb("Low mid gain") },
    { name: "lowMidQ", ...bandQ("Low mid Q") },
    { name: "highMidHz", ...bandHz("High mid frequency", 2000) },
    { name: "highMidDb", ...bandDb("High mid gain") },
    { name: "highMidQ", ...bandQ("High mid Q") },
    { name: "highHz", ...bandHz("High frequency", 8000) },
    { name: "highDb", ...bandDb("High gain") },
  ],
  compressor: [
    { name: "thresholdDb", label: "Threshold", min: -60, max: 0, step: 0.5, default: -18, unit: "dB" },
    { name: "ratio", label: "Ratio", min: 1, max: 20, step: 0.1, default: 3, unit: ":1" },
    { name: "attackSeconds", label: "Attack", min: 0.001, max: 0.1, step: 0.001, default: 0.01, unit: "s" },
    { name: "releaseSeconds", label: "Release", min: 0.01, max: 1, step: 0.01, default: 0.2, unit: "s" },
    { name: "kneeDb", label: "Knee", min: 0, max: 40, step: 0.5, default: 6, unit: "dB" },
  ],
  limiter: [
    { name: "gainDb", label: "Gain", min: 0, max: 24, step: 0.5, default: 0, unit: "dB" },
    { name: "ceilingDb", label: "Ceiling", min: -12, max: 0, step: 0.1, default: -1, unit: "dB" },
    { name: "releaseSeconds", label: "Release", min: 0.01, max: 1, step: 0.01, default: 0.2, unit: "s" },
  ],
  gate: [
    { name: "thresholdDb", label: "Threshold", min: -60, max: 0, step: 0.5, default: -36, unit: "dB" },
    { name: "releaseSeconds", label: "Release", min: 0.02, max: 1, step: 0.01, default: 0.15, unit: "s" },
    { name: "floorDb", label: "Floor", min: -60, max: 0, step: 1, default: -60, unit: "dB" },
  ],
  deesser: [
    { name: "frequencyHz", label: "Frequency", min: 2000, max: 12_000, step: 10, default: 6000, unit: "Hz" },
    { name: "thresholdDb", label: "Threshold", min: -60, max: 0, step: 0.5, default: -30, unit: "dB" },
    { name: "rangeDb", label: "Range", min: 0, max: 24, step: 0.5, default: 8, unit: "dB" },
  ],
  reverb: [
    { name: "decaySeconds", label: "Decay", min: 0.1, max: 4, step: 0.05, default: 1.2, unit: "s", isFixed: true },
    { name: "preDelaySeconds", label: "Pre-delay", min: 0, max: 0.1, step: 0.001, default: 0.01, unit: "s", isFixed: true },
    { name: "wet", label: "Amount", min: 0, max: 1, step: 0.01, default: 0.2, unit: "%" },
  ],
  delay: [
    { name: "timeBeats", label: "Time", min: 0.25, max: 2, step: 0.25, default: 0.5, unit: "beats", isFixed: true },
    { name: "feedback", label: "Feedback", min: 0, max: 0.8, step: 0.01, default: 0.35, unit: "%" },
    { name: "wet", label: "Amount", min: 0, max: 1, step: 0.01, default: 0.25, unit: "%" },
  ],
  filter: [
    { name: "lowCutHz", ...bandHz("Low cut", 20) },
    { name: "highCutHz", ...bandHz("High cut", 20_000) },
    { name: "resonanceDb", label: "Resonance", min: 0, max: 18, step: 0.5, default: 0, unit: "dB" },
  ],
  distortion: [
    { name: "driveDb", label: "Drive", min: 0, max: 48, step: 0.5, default: 24, unit: "dB" },
    { name: "toneHz", label: "Tone", min: 500, max: 16_000, step: 10, default: 5000, unit: "Hz" },
    { name: "wet", ...percent("Amount", 1) },
  ],
  saturator: [
    { name: "driveDb", label: "Drive", min: 0, max: 30, step: 0.5, default: 9, unit: "dB" },
    { name: "warmth", ...percent("Warmth", 0.3) },
    { name: "wet", ...percent("Amount", 1) },
  ],
  bitcrusher: [
    { name: "bits", label: "Bits", min: 2, max: 16, step: 1, default: 6, unit: "" },
    { name: "sampleRateHz", label: "Sample rate", min: 1000, max: 40_000, step: 100, default: 8000, unit: "Hz" },
    { name: "wet", ...percent("Amount", 1) },
  ],
  chorus: [
    { name: "rateHz", label: "Rate", min: 0.1, max: 5, step: 0.05, default: 0.8, unit: "Hz" },
    { name: "depth", ...percent("Depth", 0.4) },
    { name: "wet", ...percent("Amount", 0.4) },
  ],
  flanger: [
    { name: "rateHz", label: "Rate", min: 0.05, max: 5, step: 0.01, default: 0.25, unit: "Hz" },
    { name: "depth", ...percent("Depth", 0.7) },
    { name: "feedback", ...percent("Feedback", 0.5), max: 0.9 },
    { name: "wet", ...percent("Amount", 0.5) },
  ],
  phaser: [
    { name: "rateHz", label: "Rate", min: 0.05, max: 5, step: 0.01, default: 0.4, unit: "Hz" },
    { name: "depth", ...percent("Depth", 0.7) },
    { name: "feedback", ...percent("Feedback", 0.3), max: 0.9 },
    { name: "wet", ...percent("Amount", 0.5) },
  ],
  tremolo: [
    { name: "rateHz", label: "Rate", min: 0.1, max: 16, step: 0.05, default: 4, unit: "Hz" },
    { name: "depth", ...percent("Depth", 0.6) },
    { name: "spread", ...percent("Side to side", 0) },
  ],
  utility: [
    { name: "gainDb", label: "Gain", min: -36, max: 36, step: 0.5, default: 0, unit: "dB" },
    { name: "width", ...percent("Width", 1), max: 2 },
    { name: "mono", ...toggle("Mono") },
    { name: "flipLeft", ...toggle("Flip left") },
    { name: "flipRight", ...toggle("Flip right") },
  ],
} as const satisfies Record<TrackInsertType, readonly TrackInsertParamSpec[]>;

type ParamName<T extends TrackInsertType> = (typeof TRACK_INSERT_PARAM_SPECS)[T][number]["name"];

export type TrackInsertParams<T extends TrackInsertType> = Record<ParamName<T>, number>;

/** A device that can listen to another track, such as a kick drum that makes it duck. */
type Listener = { sidechainTrackId?: string };

type InsertByType = {
  [T in TrackInsertType]: {
    /** Unique on its track. */
    id: string;
    type: T;
    bypass: boolean;
  } & TrackInsertParams<T> &
    (T extends "compressor" ? Listener : unknown);
};

/** How an effect was made at some point, and where its knobs were then. */
export interface RecipeVersion {
  version: number;
  recipe: Recipe;
  values: Readonly<Record<string, number>>;
}

export const MAX_OTHER_RECIPE_VERSIONS = 10;

/** An effect that someone described in words. It sounds the same in every engine. */
export interface RecipeInsert {
  id: string;
  type: "recipe";
  bypass: boolean;
  recipe: Recipe;
  /** Where its knobs are, by their ids. A knob that isn't here is where the recipe starts it. */
  values: Readonly<Record<string, number>>;
  /** Counts up whenever the recipe changes. Missing on the first. */
  version?: number;
  /** The other versions that one can go back to. */
  otherVersions?: readonly RecipeVersion[];
}

/** The devices that Composer itself plays, unlike a plugin. */
export type OwnInsertType = TrackInsertType | "recipe";

export type TrackInsertOf<T extends OwnInsertType> = (InsertByType & { recipe: RecipeInsert })[T];

/** One of the devices that come with Composer. */
export type StockInsert = TrackInsertOf<TrackInsertType>;

export type OwnInsert = StockInsert | RecipeInsert;

/** An effect from outside Composer, such as a VST3 plugin. Its settings are in its own window. */
export interface PluginInsert extends PluginSound, Listener {
  id: string;
  type: "plugin";
  bypass: boolean;
}

export type TrackInsert = OwnInsert | PluginInsert;

/** A track's devices, in the order the sound runs through them. */
export type TrackInserts = readonly TrackInsert[];

/** A plugin, and how it is set. */
export interface PluginSound {
  name: string;
  /** All its settings, as base64 that only the plugin understands. Without it, it sounds as it comes. */
  state?: string;
  /** The ones that someone has chosen to move with curves. Plugins have too many to offer them all. */
  knobs?: readonly PluginKnob[];
}

/** Where a knob of a plugin is, from 0 to 1. */
export interface KnobValue {
  /** The plugin's own number for it. */
  id: number;
  value: number;
}

/** A knob, switch or menu of a plugin that curves can move. */
export interface PluginKnob extends KnobValue {
  /** What the plugin calls it. */
  name: string;
}

/** Some plugins keep their samples in there. */
const MAX_PLUGIN_STATE_LENGTH = 1 << 26;

/** The engine takes no more for one plugin. */
export const MAX_PLUGIN_KNOBS = 64;

export const pluginSoundSchema = z.object({
  name: z.string().trim().min(1).max(512),
  state: z.base64().max(MAX_PLUGIN_STATE_LENGTH).optional(),
  knobs: z
    .array(
      z.object({
        id: z.number().int().min(0).max(0xffff_ffff),
        name: z.string().trim().min(1).max(128),
        value: z.number().min(0).max(1),
      }),
    )
    .max(MAX_PLUGIN_KNOBS)
    .refine((knobs) => new Set(knobs.map(({ id }) => id)).size === knobs.length, {
      message: "a plugin has each knob once",
    })
    .readonly()
    .optional(),
});

export const MAX_TRACK_INSERTS = 16;

/** The settings of one device type, each within its range. */
export function insertParamsSchema<T extends TrackInsertType>(type: T) {
  const shape = Object.fromEntries(
    TRACK_INSERT_PARAM_SPECS[type].map(({ name, min, max, unit }) => [
      name,
      (unit === "switch" ? z.number().int() : z.number().finite()).min(min).max(max),
    ]),
  ) as Record<ParamName<T>, z.ZodNumber>;
  return z.object(shape).strict();
}

const listenerShape = { sidechainTrackId: z.string().trim().min(1).max(128).optional() };

const insertBaseShape = { id: z.string().trim().min(1).max(128), bypass: z.boolean() };

function insertSchema<T extends TrackInsertType>(type: T) {
  return insertParamsSchema(type).extend({ ...insertBaseShape, type: z.literal(type) });
}

const recipeVersionShape = {
  version: z.number().int().min(1),
  recipe: recipeSchema,
  values: recipeValuesSchema,
};

export const trackInsertsSchema = z
  .array(
    z.discriminatedUnion("type", [
      insertSchema("eq"),
      insertSchema("compressor").extend(listenerShape),
      insertSchema("limiter"),
      insertSchema("gate"),
      insertSchema("deesser"),
      insertSchema("reverb"),
      insertSchema("delay"),
      insertSchema("filter"),
      insertSchema("distortion"),
      insertSchema("saturator"),
      insertSchema("bitcrusher"),
      insertSchema("chorus"),
      insertSchema("flanger"),
      insertSchema("phaser"),
      insertSchema("tremolo"),
      insertSchema("utility"),
      z
        .object({
          ...insertBaseShape,
          type: z.literal("recipe"),
          ...recipeVersionShape,
          version: recipeVersionShape.version.optional(),
          otherVersions: z
            .array(z.object(recipeVersionShape).strict())
            .max(MAX_OTHER_RECIPE_VERSIONS)
            .readonly()
            .optional(),
        })
        .strict(),
      pluginSoundSchema
        .extend({
          ...insertBaseShape,
          ...listenerShape,
          type: z.literal("plugin"),
        })
        .strict(),
    ]),
  )
  .max(MAX_TRACK_INSERTS)
  .refine((inserts) => new Set(inserts.map(({ id }) => id)).size === inserts.length, {
    message: "device ids must be unique on a track",
  });

export function defaultInsertParams<T extends TrackInsertType>(type: T): TrackInsertParams<T> {
  return Object.fromEntries(
    TRACK_INSERT_PARAM_SPECS[type].map((spec) => [spec.name, spec.default]),
  ) as TrackInsertParams<T>;
}

export const newInsertId = () => `insert-${crypto.randomUUID()}`;

/** What people call a device. */
export function insertLabel(insert: TrackInsert): string {
  if (insert.type === "plugin") return insert.name;
  return insert.type === "recipe" ? insert.recipe.name : TRACK_INSERT_LABELS[insert.type];
}

export function createPluginInsert(name: string, id: string = newInsertId()): PluginInsert {
  return { id, type: "plugin", bypass: false, name };
}

/** A new device, on and at its default settings. */
export function createTrackInsert<T extends TrackInsertType>(
  type: T,
  id: string = newInsertId(),
): TrackInsertOf<T> {
  const insert = { id, type, bypass: false, ...defaultInsertParams(type) };
  return insert as unknown as TrackInsertOf<T>;
}

/** A new track has no devices. */
export function createDefaultTrackInserts(): TrackInserts {
  return [];
}

export function cloneTrackInserts(inserts: TrackInserts): TrackInserts {
  return inserts.map((insert) => ({ ...insert }));
}

export function activeInserts(inserts: TrackInserts): TrackInserts {
  return inserts.filter(({ bypass }) => !bypass);
}

/** Change one device's settings, keeping each within its range. */
export function updateTrackInsert<T extends TrackInsertType>(
  inserts: TrackInserts,
  insert: TrackInsertOf<T>,
  change: Partial<TrackInsertParams<T>> & { bypass?: boolean },
): TrackInserts {
  const next: Record<string, unknown> = { ...insert, bypass: change.bypass ?? insert.bypass };
  for (const { name, min, max } of TRACK_INSERT_PARAM_SPECS[insert.type]) {
    const value = (change as Partial<Record<string, number>>)[name];
    if (value === undefined || !Number.isFinite(value)) continue;
    next[name] = Math.min(max, Math.max(min, value));
  }
  return inserts.map((candidate) =>
    candidate.id === insert.id ? (next as TrackInsert) : candidate,
  );
}

export function setInsertBypass(
  inserts: TrackInserts,
  insertId: string,
  bypass: boolean,
): TrackInserts {
  return inserts.map((insert) => (insert.id === insertId ? { ...insert, bypass } : insert));
}

/** The track that a device listens to. That track can be gone. */
export const sidechainTrackIdOf = (insert: TrackInsert): string | undefined =>
  insert.type === "plugin" || insert.type === "compressor" ? insert.sidechainTrackId : undefined;

/** Have a plugin or a compressor listen to another track, or to none. */
export function withSidechain(
  inserts: TrackInserts,
  insertId: string,
  sidechainTrackId: string | undefined,
): TrackInserts {
  return inserts.map((insert) =>
    insert.id === insertId && (insert.type === "plugin" || insert.type === "compressor")
      ? { ...insert, sidechainTrackId }
      : insert,
  );
}

const changePlugin = (
  inserts: TrackInserts,
  insertId: string,
  change: (plugin: PluginInsert) => PluginInsert,
): TrackInserts =>
  inserts.map((insert) => (insert.id === insertId && insert.type === "plugin" ? change(insert) : insert));

/** Keep what a plugin says about its settings, and about where some of its knobs are now. */
export function withPluginState(
  inserts: TrackInserts,
  insertId: string,
  state: string,
  values?: readonly KnobValue[],
): TrackInserts {
  return changePlugin(inserts, insertId, (plugin) => withKnobValues({ ...plugin, state }, values));
}

/** Has curves offer another knob of a plugin. */
export function withInsertKnob(inserts: TrackInserts, insertId: string, knob: PluginKnob): TrackInserts {
  return changePlugin(inserts, insertId, (plugin) => withKnob(plugin, knob));
}

/** The same plugin if it has the knob already, or too many. */
export function withKnob<T extends PluginSound>(plugin: T, knob: PluginKnob): T {
  const { knobs = [] } = plugin;
  if (knobs.length >= MAX_PLUGIN_KNOBS || knobs.some(({ id }) => id === knob.id)) return plugin;
  return { ...plugin, knobs: [...knobs, knob] };
}

/** Has curves no longer offer a knob of a plugin. */
export function withoutInsertKnob(inserts: TrackInserts, insertId: string, knobId: number): TrackInserts {
  return changePlugin(inserts, insertId, (plugin) => withoutKnob(plugin, knobId));
}

/** The same plugin if it doesn't have the knob. */
export function withoutKnob<T extends PluginSound>(plugin: T, knobId: number): T {
  if (!plugin.knobs?.some(({ id }) => id === knobId)) return plugin;
  return { ...plugin, knobs: plugin.knobs.filter(({ id }) => id !== knobId) };
}

/** Moves the chosen knobs of a plugin to where they are now. Ignores the others. */
export function withKnobValues<T extends PluginSound>(plugin: T, values: readonly KnobValue[] = []): T {
  if (!plugin.knobs || values.length === 0) return plugin;
  const now = new Map(values.map(({ id, value }) => [id, value]));
  return { ...plugin, knobs: plugin.knobs.map((knob) => ({ ...knob, value: now.get(knob.id) ?? knob.value })) };
}

/** For a change that began before the plugins in `current` were last set in their windows. */
export function withPluginStatesOf(inserts: TrackInserts, current: TrackInserts): TrackInserts {
  return current.reduce(
    (next, insert) =>
      insert.type === "plugin"
        ? changePlugin(next, insert.id, (plugin) =>
            plugin.state === insert.state && plugin.knobs === insert.knobs
              ? plugin
              : { ...plugin, state: insert.state, knobs: insert.knobs },
          )
        : next,
    inserts,
  );
}

export function moveTrackInsert(
  inserts: TrackInserts,
  insertId: string,
  toIndex: number,
): TrackInserts {
  const moved = inserts.find(({ id }) => id === insertId);
  if (!moved) return inserts;
  const next = inserts.filter((insert) => insert !== moved);
  next.splice(Math.min(next.length, Math.max(0, toIndex)), 0, moved);
  return next;
}

/** Changes whenever the devices, their order or their settings do. */
export function trackInsertsSignature(inserts: TrackInserts): string {
  return JSON.stringify(inserts);
}

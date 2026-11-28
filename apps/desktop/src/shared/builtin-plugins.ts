import type { PluginDescriptor, PluginEngineId, PluginParamSpec } from "./plugins";

function specs(
  entries: readonly PluginParamSpec[],
): readonly PluginParamSpec[] {
  return entries;
}

const DELAY_PARAMS = specs([
  {
    name: "delayTime",
    label: "Time",
    min: 0.01,
    max: 1,
    step: 0.01,
    default: 0.25,
    unit: "s",
  },
  {
    name: "feedback",
    label: "Feedback",
    min: 0,
    max: 0.95,
    step: 0.01,
    default: 0.35,
    unit: "",
  },
  {
    name: "wet",
    label: "Wet",
    min: 0,
    max: 1,
    step: 0.01,
    default: 0.35,
    unit: "",
  },
]);

const CHORUS_PARAMS = specs([
  {
    name: "frequency",
    label: "Rate",
    min: 0.1,
    max: 8,
    step: 0.1,
    default: 1.5,
    unit: "Hz",
  },
  {
    name: "delayTime",
    label: "Delay",
    min: 1,
    max: 20,
    step: 0.5,
    default: 4,
    unit: "ms",
  },
  {
    name: "depth",
    label: "Depth",
    min: 0,
    max: 1,
    step: 0.01,
    default: 0.6,
    unit: "",
  },
  {
    name: "wet",
    label: "Wet",
    min: 0,
    max: 1,
    step: 0.01,
    default: 0.5,
    unit: "",
  },
]);

const DISTORTION_PARAMS = specs([
  {
    name: "distortion",
    label: "Drive",
    min: 0,
    max: 1,
    step: 0.01,
    default: 0.4,
    unit: "",
  },
  {
    name: "wet",
    label: "Wet",
    min: 0,
    max: 1,
    step: 0.01,
    default: 1,
    unit: "",
  },
]);

const PHASER_PARAMS = specs([
  {
    name: "frequency",
    label: "Rate",
    min: 0.1,
    max: 8,
    step: 0.1,
    default: 0.5,
    unit: "Hz",
  },
  {
    name: "octaves",
    label: "Octaves",
    min: 1,
    max: 6,
    step: 1,
    default: 3,
    unit: "",
  },
  {
    name: "baseFrequency",
    label: "Base",
    min: 50,
    max: 1000,
    step: 10,
    default: 350,
    unit: "Hz",
  },
  {
    name: "wet",
    label: "Wet",
    min: 0,
    max: 1,
    step: 0.01,
    default: 0.5,
    unit: "",
  },
]);

const AUTO_FILTER_PARAMS = specs([
  {
    name: "frequency",
    label: "Rate",
    min: 0.1,
    max: 8,
    step: 0.1,
    default: 1,
    unit: "Hz",
  },
  {
    name: "baseFrequency",
    label: "Base",
    min: 50,
    max: 2000,
    step: 10,
    default: 200,
    unit: "Hz",
  },
  {
    name: "octaves",
    label: "Octaves",
    min: 1,
    max: 6,
    step: 1,
    default: 2.6,
    unit: "",
  },
  {
    name: "wet",
    label: "Wet",
    min: 0,
    max: 1,
    step: 0.01,
    default: 1,
    unit: "",
  },
]);

const FM_BELL_PARAMS = specs([
  {
    name: "harmonicity",
    label: "Harmonicity",
    min: 0.5,
    max: 8,
    step: 0.1,
    default: 3.2,
    unit: "",
  },
  {
    name: "modulationIndex",
    label: "Mod index",
    min: 0,
    max: 40,
    step: 0.5,
    default: 12,
    unit: "",
  },
  {
    name: "attack",
    label: "Attack",
    min: 0.001,
    max: 1,
    step: 0.001,
    default: 0.01,
    unit: "s",
  },
  {
    name: "release",
    label: "Release",
    min: 0.05,
    max: 4,
    step: 0.05,
    default: 1.2,
    unit: "s",
  },
]);

const SUPER_SAW_PARAMS = specs([
  {
    name: "detune",
    label: "Detune",
    min: 0,
    max: 40,
    step: 1,
    default: 18,
    unit: "cents",
  },
  {
    name: "attack",
    label: "Attack",
    min: 0.001,
    max: 2,
    step: 0.001,
    default: 0.08,
    unit: "s",
  },
  {
    name: "release",
    label: "Release",
    min: 0.05,
    max: 4,
    step: 0.05,
    default: 0.6,
    unit: "s",
  },
  {
    name: "filterFreq",
    label: "Filter",
    min: 200,
    max: 8000,
    step: 50,
    default: 2200,
    unit: "Hz",
  },
]);

function builtin(
  id: string,
  name: string,
  vendor: string,
  kind: PluginDescriptor["kind"],
  engine: PluginEngineId,
  params: readonly PluginParamSpec[],
): PluginDescriptor {
  return {
    id,
    name,
    vendor,
    version: "1.0.0",
    kind,
    engine,
    params,
    source: "builtin",
    loadable: true,
  };
}

/** Catalog of bundled Composer-hosted plugins (instruments + FX). */
export const BUILTIN_PLUGINS: readonly PluginDescriptor[] = [
  builtin(
    "composer.builtin.delay",
    "Studio Delay",
    "Composer",
    "effect",
    "composer.engine.delay",
    DELAY_PARAMS,
  ),
  builtin(
    "composer.builtin.chorus",
    "Wide Chorus",
    "Composer",
    "effect",
    "composer.engine.chorus",
    CHORUS_PARAMS,
  ),
  builtin(
    "composer.builtin.distortion",
    "Drive",
    "Composer",
    "effect",
    "composer.engine.distortion",
    DISTORTION_PARAMS,
  ),
  builtin(
    "composer.builtin.phaser",
    "Analog Phaser",
    "Composer",
    "effect",
    "composer.engine.phaser",
    PHASER_PARAMS,
  ),
  builtin(
    "composer.builtin.autoFilter",
    "Motion Filter",
    "Composer",
    "effect",
    "composer.engine.autoFilter",
    AUTO_FILTER_PARAMS,
  ),
  // Third-party-style bundled demos (same engines, different vendors/presets).
  builtin(
    "northwind.tape-echo",
    "Tape Echo",
    "Northwind Audio",
    "effect",
    "composer.engine.delay",
    specs([
      { ...DELAY_PARAMS[0]!, default: 0.38 },
      { ...DELAY_PARAMS[1]!, default: 0.55 },
      { ...DELAY_PARAMS[2]!, default: 0.45 },
    ]),
  ),
  builtin(
    "lumen.glass-chorus",
    "Glass Chorus",
    "Lumen Devices",
    "effect",
    "composer.engine.chorus",
    specs([
      { ...CHORUS_PARAMS[0]!, default: 0.8 },
      { ...CHORUS_PARAMS[1]!, default: 6 },
      { ...CHORUS_PARAMS[2]!, default: 0.85 },
      { ...CHORUS_PARAMS[3]!, default: 0.65 },
    ]),
  ),
  builtin(
    "composer.builtin.fmBell",
    "FM Bell",
    "Composer",
    "instrument",
    "composer.engine.fmBell",
    FM_BELL_PARAMS,
  ),
  builtin(
    "composer.builtin.superSaw",
    "Super Saw",
    "Composer",
    "instrument",
    "composer.engine.superSaw",
    SUPER_SAW_PARAMS,
  ),
  builtin(
    "orbit.crystal-bell",
    "Crystal Bell",
    "Orbit Instruments",
    "instrument",
    "composer.engine.fmBell",
    specs([
      { ...FM_BELL_PARAMS[0]!, default: 4.5 },
      { ...FM_BELL_PARAMS[1]!, default: 18 },
      { ...FM_BELL_PARAMS[2]!, default: 0.005 },
      { ...FM_BELL_PARAMS[3]!, default: 2.4 },
    ]),
  ),
];

export const BUILTIN_PLUGIN_BY_ID: ReadonlyMap<string, PluginDescriptor> = new Map(
  BUILTIN_PLUGINS.map((plugin) => [plugin.id, plugin]),
);

export function getBuiltinPlugin(pluginId: string): PluginDescriptor | undefined {
  return BUILTIN_PLUGIN_BY_ID.get(pluginId);
}

export function listBuiltinEffectPlugins(): PluginDescriptor[] {
  return BUILTIN_PLUGINS.filter((plugin) => plugin.kind === "effect");
}

export function listBuiltinInstrumentPlugins(): PluginDescriptor[] {
  return BUILTIN_PLUGINS.filter((plugin) => plugin.kind === "instrument");
}

/** Default params for an engine when a user manifest omits `params`. */
export function defaultParamsForEngine(
  engine: PluginEngineId,
): readonly PluginParamSpec[] {
  switch (engine) {
    case "composer.engine.delay":
      return DELAY_PARAMS;
    case "composer.engine.chorus":
      return CHORUS_PARAMS;
    case "composer.engine.distortion":
      return DISTORTION_PARAMS;
    case "composer.engine.phaser":
      return PHASER_PARAMS;
    case "composer.engine.autoFilter":
      return AUTO_FILTER_PARAMS;
    case "composer.engine.fmBell":
      return FM_BELL_PARAMS;
    case "composer.engine.superSaw":
      return SUPER_SAW_PARAMS;
    default: {
      const _exhaustive: never = engine;
      return _exhaustive;
    }
  }
}

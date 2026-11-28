import { z } from "zod";

/**
 * Electron-appropriate plugin hosting for Composer.
 *
 * Native AU/VST hosts are out of scope for the Web Audio renderer. Instead,
 * Composer hosts **Composer Plugin Packages**: descriptors + a known DSP
 * engine id. Built-in and user-scanned plugins share the same rack model.
 */

export const PLUGIN_KINDS = ["effect", "instrument"] as const;
export type PluginKind = (typeof PLUGIN_KINDS)[number];

export const PLUGIN_SOURCES = ["builtin", "user"] as const;
export type PluginSource = (typeof PLUGIN_SOURCES)[number];

/** Stable engine ids implemented by the renderer plugin host. */
export const PLUGIN_ENGINE_IDS = [
  "composer.engine.delay",
  "composer.engine.chorus",
  "composer.engine.distortion",
  "composer.engine.phaser",
  "composer.engine.autoFilter",
  "composer.engine.fmBell",
  "composer.engine.superSaw",
] as const;

export type PluginEngineId = (typeof PLUGIN_ENGINE_IDS)[number];

export interface PluginParamSpec {
  name: string;
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
  unit: string;
}

export interface PluginDescriptor {
  id: string;
  name: string;
  vendor: string;
  version: string;
  kind: PluginKind;
  engine: PluginEngineId;
  params: readonly PluginParamSpec[];
  source: PluginSource;
  /** Absolute path to the manifest when {@link source} is `user`. */
  manifestPath?: string;
  /** True when the engine is available in this build. */
  loadable: boolean;
}

/** Persisted instance on a track FX rack. */
export interface PluginRackInstance {
  instanceId: string;
  pluginId: string;
  bypass: boolean;
  params: Record<string, number>;
}

export const MAX_FX_RACK_PLUGINS = 16;

const finiteNumber = z.number().finite();

export const pluginParamSpecSchema = z
  .object({
    name: z.string().trim().min(1).max(64),
    label: z.string().trim().min(1).max(64),
    min: finiteNumber,
    max: finiteNumber,
    step: finiteNumber.positive(),
    default: finiteNumber,
    unit: z.string().max(16),
  })
  .strict()
  .refine((spec) => spec.min <= spec.max, {
    message: "param min must be <= max",
  })
  .refine((spec) => spec.default >= spec.min && spec.default <= spec.max, {
    message: "param default must be within min/max",
  });

export const pluginEngineIdSchema = z.enum(PLUGIN_ENGINE_IDS);

export const pluginKindSchema = z.enum(PLUGIN_KINDS);

/** On-disk / IPC manifest (user plugins + catalog entries). */
export const composerPluginManifestSchema = z
  .object({
    id: z
      .string()
      .trim()
      .min(3)
      .max(128)
      .regex(/^[a-z0-9]+(\.[a-z0-9_-]+)+$/i, "plugin id must be dotted"),
    name: z.string().trim().min(1).max(80),
    vendor: z.string().trim().min(1).max(80),
    version: z.string().trim().min(1).max(32),
    kind: pluginKindSchema,
    engine: pluginEngineIdSchema,
    params: z.array(pluginParamSpecSchema).max(32).optional(),
  })
  .strict();

export type ComposerPluginManifest = z.infer<typeof composerPluginManifestSchema>;

export const pluginRackInstanceSchema = z
  .object({
    instanceId: z.string().trim().min(1).max(128),
    pluginId: z.string().trim().min(3).max(128),
    bypass: z.boolean(),
    params: z.record(z.string().min(1).max(64), finiteNumber),
  })
  .strict();

export const fxRackSchema = z.array(pluginRackInstanceSchema).max(MAX_FX_RACK_PLUGINS);

export function createDefaultFxRack(): PluginRackInstance[] {
  return [];
}

export function cloneFxRack(rack: readonly PluginRackInstance[]): PluginRackInstance[] {
  return rack.map((instance) => ({
    instanceId: instance.instanceId,
    pluginId: instance.pluginId,
    bypass: instance.bypass,
    params: { ...instance.params },
  }));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function createPluginInstanceId(prefix = "plug"): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

export function defaultParamsForDescriptor(
  descriptor: Pick<PluginDescriptor, "params">,
): Record<string, number> {
  const params: Record<string, number> = {};
  for (const spec of descriptor.params) {
    params[spec.name] = spec.default;
  }
  return params;
}

export function createPluginRackInstance(
  descriptor: PluginDescriptor,
  options?: { bypass?: boolean; params?: Record<string, number> },
): PluginRackInstance {
  const defaults = defaultParamsForDescriptor(descriptor);
  const params = { ...defaults };
  if (options?.params) {
    for (const [key, value] of Object.entries(options.params)) {
      if (!(key in defaults) || !Number.isFinite(value)) continue;
      const spec = descriptor.params.find((entry) => entry.name === key);
      if (!spec) continue;
      params[key] = clamp(value, spec.min, spec.max);
    }
  }
  return {
    instanceId: createPluginInstanceId(),
    pluginId: descriptor.id,
    bypass: options?.bypass ?? false,
    params,
  };
}

export function clampPluginParam(
  descriptor: Pick<PluginDescriptor, "params">,
  param: string,
  value: number,
): number | null {
  if (!Number.isFinite(value)) return null;
  const spec = descriptor.params.find((entry) => entry.name === param);
  if (!spec) return null;
  return clamp(value, spec.min, spec.max);
}

export function updatePluginRackBypass(
  rack: readonly PluginRackInstance[],
  instanceId: string,
  bypass: boolean,
): PluginRackInstance[] | null {
  const index = rack.findIndex((entry) => entry.instanceId === instanceId);
  if (index < 0) return null;
  if (rack[index]!.bypass === bypass) return null;
  const next = cloneFxRack(rack);
  next[index] = { ...next[index]!, bypass };
  return next;
}

export function updatePluginRackParam(
  rack: readonly PluginRackInstance[],
  instanceId: string,
  param: string,
  value: number,
  descriptor: Pick<PluginDescriptor, "params">,
): PluginRackInstance[] | null {
  const index = rack.findIndex((entry) => entry.instanceId === instanceId);
  if (index < 0) return null;
  const clamped = clampPluginParam(descriptor, param, value);
  if (clamped === null) return null;
  const current = rack[index]!;
  if (current.params[param] === clamped) return null;
  const next = cloneFxRack(rack);
  next[index] = {
    ...current,
    params: { ...current.params, [param]: clamped },
  };
  return next;
}

export function removePluginRackInstance(
  rack: readonly PluginRackInstance[],
  instanceId: string,
): PluginRackInstance[] | null {
  const index = rack.findIndex((entry) => entry.instanceId === instanceId);
  if (index < 0) return null;
  const next = cloneFxRack(rack);
  next.splice(index, 1);
  return next;
}

export function movePluginRackInstance(
  rack: readonly PluginRackInstance[],
  instanceId: string,
  toIndex: number,
): PluginRackInstance[] | null {
  const fromIndex = rack.findIndex((entry) => entry.instanceId === instanceId);
  if (fromIndex < 0) return null;
  if (!Number.isInteger(toIndex) || toIndex < 0 || toIndex >= rack.length) {
    return null;
  }
  if (fromIndex === toIndex) return null;
  const next = cloneFxRack(rack);
  const [removed] = next.splice(fromIndex, 1);
  if (!removed) return null;
  next.splice(toIndex, 0, removed);
  return next;
}

function formatSignatureNumber(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(6).replace(/\.?0+$/, "");
}

/** Topology: ordered plugin ids + bypass flags. */
export function fxRackGraphSignature(rack: readonly PluginRackInstance[]): string {
  if (rack.length === 0) return "";
  return rack
    .map((instance) => `${instance.pluginId}:${instance.bypass ? "b" : "a"}`)
    .join("|");
}

/** Parameter fingerprint in instance order. */
export function fxRackParameterSignature(rack: readonly PluginRackInstance[]): string {
  if (rack.length === 0) return "";
  return rack
    .map((instance) => {
      const keys = Object.keys(instance.params).sort();
      const body = keys
        .map((key) => `${key}=${formatSignatureNumber(instance.params[key]!)}`)
        .join(",");
      return `${instance.instanceId}:{${body}}`;
    })
    .join("|");
}

export function fxRackPlaybackSignature(rack: readonly PluginRackInstance[]): string {
  return `${fxRackGraphSignature(rack)};${fxRackParameterSignature(rack)}`;
}

export function countEnabledFxRackPlugins(rack: readonly PluginRackInstance[]): number {
  return rack.filter((instance) => !instance.bypass).length;
}

export function isPluginEngineId(value: string): value is PluginEngineId {
  return (PLUGIN_ENGINE_IDS as readonly string[]).includes(value);
}

import {
  BUILTIN_PLUGINS,
  defaultParamsForEngine,
  getBuiltinPlugin,
} from "@composer/desktop/shared/builtin-plugins";
import {
  composerPluginManifestSchema,
  type ComposerPluginManifest,
  type PluginDescriptor,
  type PluginKind,
} from "@composer/desktop/shared/plugins";

let userPlugins: PluginDescriptor[] = [];

function descriptorFromManifest(
  manifest: ComposerPluginManifest,
  source: PluginDescriptor["source"],
  manifestPath?: string,
): PluginDescriptor {
  const params = manifest.params?.length
    ? manifest.params
    : defaultParamsForEngine(manifest.engine);
  return {
    id: manifest.id,
    name: manifest.name,
    vendor: manifest.vendor,
    version: manifest.version,
    kind: manifest.kind,
    engine: manifest.engine,
    params,
    source,
    manifestPath,
    loadable: true,
  };
}

/** Replace the user-scanned plugin list (from main-process IPC). */
export function setUserPluginCatalog(descriptors: readonly PluginDescriptor[]): void {
  userPlugins = descriptors.map((entry) => ({ ...entry, params: [...entry.params] }));
}

/** Parse and register a single user manifest payload. */
export function registerUserPluginManifest(
  raw: unknown,
  manifestPath: string,
): PluginDescriptor | null {
  const parsed = composerPluginManifestSchema.safeParse(raw);
  if (!parsed.success) return null;
  if (getBuiltinPlugin(parsed.data.id)) return null;
  return descriptorFromManifest(parsed.data, "user", manifestPath);
}

export function listPluginCatalog(kind?: PluginKind): PluginDescriptor[] {
  const all = [...BUILTIN_PLUGINS, ...userPlugins];
  if (!kind) return all;
  return all.filter((plugin) => plugin.kind === kind);
}

export function resolvePluginDescriptor(pluginId: string): PluginDescriptor | undefined {
  return getBuiltinPlugin(pluginId) ?? userPlugins.find((plugin) => plugin.id === pluginId);
}

export function resetPluginRegistryForTests(): void {
  userPlugins = [];
}

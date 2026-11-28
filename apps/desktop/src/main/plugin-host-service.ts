import { mkdir, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { shell } from "electron";

import {
  BUILTIN_PLUGINS,
  defaultParamsForEngine,
  getBuiltinPlugin,
} from "../shared/builtin-plugins";
import {
  composerPluginManifestSchema,
  type PluginDescriptor,
} from "../shared/plugins";

export const PLUGINS_SUBDIRECTORY = "plugins";
export const COMPOSER_PLUGIN_MANIFEST = "composer-plugin.json";

export class PluginHostService {
  constructor(private readonly userDataDirectory: string) {}

  getPluginsRoot(): string {
    return path.join(this.userDataDirectory, PLUGINS_SUBDIRECTORY);
  }

  async ensurePluginsRoot(): Promise<string> {
    const root = this.getPluginsRoot();
    await mkdir(root, { recursive: true });
    return root;
  }

  async listUserPlugins(): Promise<PluginDescriptor[]> {
    const root = await this.ensurePluginsRoot();
    let entries: Array<{ name: string; isDirectory: () => boolean }>;
    try {
      entries = await readdir(root, { withFileTypes: true });
    } catch {
      return [];
    }

    const descriptors: PluginDescriptor[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const manifestPath = path.join(root, entry.name, COMPOSER_PLUGIN_MANIFEST);
      let raw: string;
      try {
        raw = await readFile(manifestPath, "utf8");
      } catch {
        continue;
      }

      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(raw);
      } catch {
        continue;
      }

      const parsed = composerPluginManifestSchema.safeParse(parsedJson);
      if (!parsed.success) continue;
      if (getBuiltinPlugin(parsed.data.id)) continue;
      if (descriptors.some((plugin) => plugin.id === parsed.data.id)) continue;

      descriptors.push({
        id: parsed.data.id,
        name: parsed.data.name,
        vendor: parsed.data.vendor,
        version: parsed.data.version,
        kind: parsed.data.kind,
        engine: parsed.data.engine,
        params: parsed.data.params ?? defaultParamsForEngine(parsed.data.engine),
        source: "user",
        manifestPath,
        loadable: true,
      });
    }

    descriptors.sort((left, right) => left.id.localeCompare(right.id));
    return descriptors;
  }

  async listCatalog(): Promise<PluginDescriptor[]> {
    const user = await this.listUserPlugins();
    return [...BUILTIN_PLUGINS, ...user];
  }

  async revealPluginsFolder(): Promise<void> {
    const root = await this.ensurePluginsRoot();
    await shell.openPath(root);
  }
}
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { BUILTIN_PLUGINS } from "../shared/builtin-plugins";

vi.mock("electron", () => ({
  shell: {
    openPath: vi.fn(),
  },
}));

import { shell } from "electron";

import {
  COMPOSER_PLUGIN_MANIFEST,
  PluginHostService,
} from "./plugin-host-service";

const VALID_MANIFEST = {
  id: "acme.custom-echo",
  name: "Custom Echo",
  vendor: "Acme",
  version: "2.0.0",
  kind: "effect",
  engine: "composer.engine.delay",
  params: [
    {
      name: "delayTime",
      label: "Time",
      min: 0.01,
      max: 1,
      step: 0.01,
      default: 0.5,
      unit: "s",
    },
    {
      name: "feedback",
      label: "Feedback",
      min: 0,
      max: 0.95,
      step: 0.01,
      default: 0.2,
      unit: "",
    },
    {
      name: "wet",
      label: "Wet",
      min: 0,
      max: 1,
      step: 0.01,
      default: 0.8,
      unit: "",
    },
  ],
} as const;

async function writeUserPlugin(
  pluginsRoot: string,
  folder: string,
  manifest: object,
): Promise<string> {
  const pluginDir = path.join(pluginsRoot, folder);
  await mkdir(pluginDir, { recursive: true });
  const manifestPath = path.join(pluginDir, COMPOSER_PLUGIN_MANIFEST);
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  return manifestPath;
}

describe("PluginHostService", () => {
  beforeEach(() => {
    vi.mocked(shell.openPath).mockReset();
    vi.mocked(shell.openPath).mockResolvedValue("");
  });

  it("creates the plugins root under userData", async () => {
    const userData = await mkdtemp(path.join(os.tmpdir(), "composer-plugin-host-"));
    try {
      const service = new PluginHostService(userData);
      const root = service.getPluginsRoot();
      expect(root).toBe(path.join(userData, "plugins"));

      await service.listUserPlugins();
      const children = await readdir(root);
      expect(children).toEqual([]);
    } finally {
      await rm(userData, { recursive: true, force: true });
    }
  });

  it("parses immediate child folders and skips builtin id collisions", async () => {
    const userData = await mkdtemp(path.join(os.tmpdir(), "composer-plugin-host-"));
    const service = new PluginHostService(userData);
    const root = service.getPluginsRoot();

    try {
      const manifestPath = await writeUserPlugin(root, "custom-echo", VALID_MANIFEST);
      await writeUserPlugin(root, "builtin-clone", {
        ...VALID_MANIFEST,
        id: "composer.builtin.delay",
      });
      await writeFile(path.join(root, "loose-manifest.json"), "{}");
      await mkdir(path.join(root, "empty-plugin"));

      const plugins = await service.listUserPlugins();
      expect(plugins).toHaveLength(1);
      expect(plugins[0]).toMatchObject({
        id: "acme.custom-echo",
        source: "user",
        manifestPath,
        loadable: true,
        params: VALID_MANIFEST.params,
      });
    } finally {
      await rm(userData, { recursive: true, force: true });
    }
  });

  it("uses default params for the engine when manifest omits params", async () => {
    const userData = await mkdtemp(path.join(os.tmpdir(), "composer-plugin-host-"));
    const service = new PluginHostService(userData);
    const root = service.getPluginsRoot();

    try {
      await writeUserPlugin(root, "defaults-only", {
        id: "vendor.minimal-delay",
        name: "Minimal Delay",
        vendor: "Vendor",
        version: "0.1.0",
        kind: "effect",
        engine: "composer.engine.delay",
      });

      const plugins = await service.listUserPlugins();
      expect(plugins).toHaveLength(1);
      expect(plugins[0]!.params.map((param) => param.name)).toEqual([
        "delayTime",
        "feedback",
        "wet",
      ]);
      expect(plugins[0]!.params[0]!.default).toBe(0.25);
    } finally {
      await rm(userData, { recursive: true, force: true });
    }
  });

  it("merges builtins with sorted user plugins in listCatalog", async () => {
    const userData = await mkdtemp(path.join(os.tmpdir(), "composer-plugin-host-"));
    const service = new PluginHostService(userData);
    const root = service.getPluginsRoot();

    try {
      await writeUserPlugin(root, "z-plugin", {
        ...VALID_MANIFEST,
        id: "zulu.zebra-delay",
        name: "Zebra",
      });
      await writeUserPlugin(root, "a-plugin", VALID_MANIFEST);

      const catalog = await service.listCatalog();
      expect(catalog.slice(0, BUILTIN_PLUGINS.length)).toEqual([...BUILTIN_PLUGINS]);
      const userIds = catalog.slice(BUILTIN_PLUGINS.length).map((entry) => entry.id);
      expect(userIds).toEqual(["acme.custom-echo", "zulu.zebra-delay"]);
    } finally {
      await rm(userData, { recursive: true, force: true });
    }
  });

  it("reveals the plugins folder in the shell", async () => {
    const userData = await mkdtemp(path.join(os.tmpdir(), "composer-plugin-host-"));
    const service = new PluginHostService(userData);

    try {
      await service.revealPluginsFolder();
      expect(shell.openPath).toHaveBeenCalledWith(path.join(userData, "plugins"));
    } finally {
      await rm(userData, { recursive: true, force: true });
    }
  });
});
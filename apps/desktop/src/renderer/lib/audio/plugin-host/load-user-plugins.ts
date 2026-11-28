import { setUserPluginCatalog } from "./plugin-registry";

/** Pull user-scanned plugins from main and merge into the renderer catalog. */
export async function loadUserPluginsIntoRegistry(): Promise<void> {
  const api = window.composer?.plugins;
  if (!api?.listUser) return;
  try {
    const userPlugins = await api.listUser();
    setUserPluginCatalog(userPlugins);
  } catch {
    setUserPluginCatalog([]);
  }
}
